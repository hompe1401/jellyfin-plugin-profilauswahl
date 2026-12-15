using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Profilauswahl;

/// <summary>
/// Fügt in die index.html der Jellyfin-Weboberfläche ein kleines Script ein,
/// das einen "Profil wechseln"-Knopf anzeigt.
/// </summary>
public static class WebIndexInjector
{
    private const string StartMarker = "<!-- profilauswahl:start -->";
    private const string EndMarker = "<!-- profilauswahl:end -->";
    private const string ScriptTag =
        StartMarker + "<script defer src=\"../Profilauswahl/ClientScript\"></script>" + EndMarker;

    /// <summary>Injects the script tag. Returns true on success.</summary>
    public static bool Inject(string? webPath, ILogger? logger)
    {
        var index = GetIndexPath(webPath);
        if (index is null)
        {
            logger?.LogWarning("Profilauswahl: index.html der Weboberfläche nicht gefunden ({Path}).", webPath);
            return false;
        }

        try
        {
            var html = File.ReadAllText(index);
            if (html.Contains(StartMarker, StringComparison.Ordinal))
            {
                return true;
            }

            var pos = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
            if (pos < 0)
            {
                logger?.LogWarning("Profilauswahl: </body> in {Index} nicht gefunden.", index);
                return false;
            }

            html = html.Insert(pos, ScriptTag);
            File.WriteAllText(index, html);
            logger?.LogInformation("Profilauswahl: Knopf in {Index} eingefügt.", index);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger?.LogWarning(
                ex,
                "Profilauswahl: Konnte {Index} nicht beschreiben. Die Profilauswahl funktioniert trotzdem unter /Profilauswahl, nur ohne Knopf in der Weboberfläche.",
                index);
            return false;
        }
    }

    /// <summary>Removes the script tag again.</summary>
    public static void Remove(string? webPath, ILogger? logger)
    {
        var index = GetIndexPath(webPath);
        if (index is null)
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
            logger?.LogInformation("Profilauswahl: Knopf aus {Index} entfernt.", index);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger?.LogWarning(ex, "Profilauswahl: Konnte {Index} nicht bereinigen.", index);
        }
    }

    private static string? GetIndexPath(string? webPath)
    {
        if (string.IsNullOrEmpty(webPath))
        {
            return null;
        }

        var index = Path.Combine(webPath, "index.html");
        return File.Exists(index) ? index : null;
    }
}

/// <summary>
/// Wendet die Einstellung "Knopf einfügen" beim Start und bei jeder Konfigurationsänderung an.
/// </summary>
public sealed class WebIndexInjectorService : IHostedService
{
    private readonly IApplicationPaths _paths;
    private readonly ILogger<WebIndexInjectorService> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="WebIndexInjectorService"/> class.
    /// </summary>
    public WebIndexInjectorService(IApplicationPaths paths, ILogger<WebIndexInjectorService> logger)
    {
        _paths = paths;
        _logger = logger;
    }

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        if (Plugin.Instance is { } plugin)
        {
            plugin.ConfigurationChanged += OnConfigurationChanged;
            Apply();
        }

        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken)
    {
        if (Plugin.Instance is { } plugin)
        {
            plugin.ConfigurationChanged -= OnConfigurationChanged;
        }

        return Task.CompletedTask;
    }

    private void OnConfigurationChanged(object? sender, MediaBrowser.Model.Plugins.BasePluginConfiguration e) => Apply();

    private void Apply()
    {
        if (Plugin.Instance?.Configuration.InjectWebButton == true)
        {
            WebIndexInjector.Inject(_paths.WebPath, _logger);
        }
        else
        {
            WebIndexInjector.Remove(_paths.WebPath, _logger);
        }
    }
}

/// <summary>
/// Registriert die Dienste des Plugins.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddHostedService<WebIndexInjectorService>();
    }
}
