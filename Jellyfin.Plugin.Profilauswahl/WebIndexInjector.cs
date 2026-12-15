using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Profilauswahl;

/// <summary>
/// Bindet das Profilauswahl-Script in die index.html der Jellyfin-Weboberfläche ein.
/// Das passiert beim Ausliefern der Seite (Middleware), es wird also keine Datei verändert.
/// So funktioniert es auch, wenn der Web-Ordner schreibgeschützt ist (Docker, TrueNAS, …).
/// </summary>
public static class WebIndexInjector
{
    private const string StartMarker = "<!-- profilauswahl:start -->";
    private const string EndMarker = "<!-- profilauswahl:end -->";
    private const string ScriptTag =
        StartMarker + "<script defer src=\"../Profilauswahl/ClientScript\"></script>" + EndMarker;

    /// <summary>Fügt das Script-Tag in ein HTML-Dokument ein (falls noch nicht vorhanden).</summary>
    public static string InjectInto(string html)
    {
        if (html.Contains("Profilauswahl/ClientScript", StringComparison.OrdinalIgnoreCase))
        {
            return html;
        }

        var pos = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        return pos < 0 ? html + ScriptTag : html.Insert(pos, ScriptTag);
    }

    /// <summary>Entfernt ein von Version 1.0/1.1 direkt in die Datei geschriebenes Script-Tag wieder.</summary>
    public static void Remove(string? webPath, ILogger? logger)
    {
        if (string.IsNullOrEmpty(webPath))
        {
            return;
        }

        var index = Path.Combine(webPath, "index.html");
        if (!File.Exists(index))
        {
            return;
        }

        try
        {
            var html = File.ReadAllText(index);
            var start = html.IndexOf(StartMarker, StringComparison.Ordinal);
            if (start < 0)
            {
                return;
            }

            var end = html.IndexOf(EndMarker, start, StringComparison.Ordinal);
            if (end < 0)
            {
                return;
            }

            html = html.Remove(start, end + EndMarker.Length - start);
            File.WriteAllText(index, html);
            logger?.LogInformation("Profilauswahl: altes Script-Tag aus {Index} entfernt.", index);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger?.LogDebug(ex, "Profilauswahl: Konnte {Index} nicht bereinigen.", index);
        }
    }
}

/// <summary>
/// Middleware: ergänzt die ausgelieferte /web/index.html um das Profilauswahl-Script.
/// </summary>
public sealed class IndexInjectionMiddleware
{
    private readonly RequestDelegate _next;

    /// <summary>
    /// Initializes a new instance of the <see cref="IndexInjectionMiddleware"/> class.
    /// </summary>
    public IndexInjectionMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    /// <summary>Verarbeitet eine Anfrage.</summary>
    public async Task InvokeAsync(HttpContext context)
    {
        var path = context.Request.Path.Value ?? string.Empty;
        if (!HttpMethods.IsGet(context.Request.Method)
            || Plugin.Instance?.Configuration.InjectWebButton == false
            || !IsWebIndex(path))
        {
            await _next(context).ConfigureAwait(false);
            return;
        }

        // Unkomprimiert und vollständig (kein 304) anfordern, damit wir das HTML ergänzen können
        context.Request.Headers.Remove("Accept-Encoding");
        context.Request.Headers.Remove("If-None-Match");
        context.Request.Headers.Remove("If-Modified-Since");

        var originalBody = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await _next(context).ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = originalBody;
        }

        buffer.Position = 0;
        var isHtml = context.Response.StatusCode == StatusCodes.Status200OK
            && (context.Response.ContentType?.Contains("text/html", StringComparison.OrdinalIgnoreCase) ?? false)
            && !context.Response.Headers.ContainsKey("Content-Encoding");

        if (!isHtml)
        {
            await buffer.CopyToAsync(originalBody).ConfigureAwait(false);
            return;
        }

        var html = Encoding.UTF8.GetString(buffer.ToArray());
        var bytes = Encoding.UTF8.GetBytes(WebIndexInjector.InjectInto(html));
        context.Response.Headers.Remove("ETag");
        context.Response.Headers.Remove("Last-Modified");
        context.Response.Headers["Cache-Control"] = "no-cache";
        context.Response.ContentLength = bytes.Length;
        await originalBody.WriteAsync(bytes).ConfigureAwait(false);
    }

    private static bool IsWebIndex(string path)
    {
        return path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase)
            || path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase);
    }
}

/// <summary>
/// Hängt die Middleware ganz vorne in die ASP.NET-Pipeline von Jellyfin.
/// </summary>
public sealed class IndexInjectionStartupFilter : IStartupFilter
{
    /// <inheritdoc />
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
    {
        return app =>
        {
            app.UseMiddleware<IndexInjectionMiddleware>();
            next(app);
        };
    }
}

/// <summary>
/// Räumt beim Start Script-Tags älterer Plugin-Versionen aus der index.html auf.
/// </summary>
public sealed class WebIndexCleanupService : IHostedService
{
    private readonly IApplicationPaths _paths;
    private readonly ILogger<WebIndexCleanupService> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="WebIndexCleanupService"/> class.
    /// </summary>
    public WebIndexCleanupService(IApplicationPaths paths, ILogger<WebIndexCleanupService> logger)
    {
        _paths = paths;
        _logger = logger;
    }

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        WebIndexInjector.Remove(_paths.WebPath, _logger);
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}

/// <summary>
/// Registriert die Dienste des Plugins.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddTransient<IStartupFilter, IndexInjectionStartupFilter>();
        serviceCollection.AddHostedService<WebIndexCleanupService>();
    }
}
