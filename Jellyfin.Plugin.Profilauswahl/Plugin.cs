using System;
using System.Collections.Generic;
using Jellyfin.Plugin.Profilauswahl.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace Jellyfin.Plugin.Profilauswahl;

/// <summary>
/// Profilauswahl: Ein Haushalts-Konto einloggen, danach Profile ohne Passwort wechseln.
/// </summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    /// <summary>Fester Plugin-GUID.</summary>
    public static readonly Guid PluginId = new("6f2b8c1e-4d3a-4b7e-9a51-2c8e7f0d9b13");

    private readonly IApplicationPaths _applicationPaths;

    /// <summary>
    /// Initializes a new instance of the <see cref="Plugin"/> class.
    /// </summary>
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
        _applicationPaths = applicationPaths;
    }

    /// <summary>Gets the current plugin instance.</summary>
    public static Plugin? Instance { get; private set; }

    /// <inheritdoc />
    public override string Name => "Profilauswahl";

    /// <inheritdoc />
    public override Guid Id => PluginId;

    /// <inheritdoc />
    public override string Description =>
        "Netflix-ähnliche Profilauswahl: ein Haushalts-Konto anmelden, danach ohne Passwort zwischen Profilen wechseln.";

    /// <inheritdoc />
    public IEnumerable<PluginPageInfo> GetPages()
    {
        return new[]
        {
            new PluginPageInfo
            {
                Name = "Profilauswahl",
                EmbeddedResourcePath = GetType().Namespace + ".Web.configPage.html"
            }
        };
    }

    /// <inheritdoc />
    public override void OnUninstalling()
    {
        WebIndexInjector.Remove(_applicationPaths.WebPath, null);
        base.OnUninstalling();
    }
}
