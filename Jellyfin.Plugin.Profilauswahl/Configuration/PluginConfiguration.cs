using System;
using System.Collections.Generic;
using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.Profilauswahl.Configuration;

/// <summary>
/// Plugin-Konfiguration (wird von Jellyfin als XML gespeichert).
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>
    /// Gets or sets the households. Ein Haushalt = ein Login-Konto + beliebig viele Profile.
    /// </summary>
    public List<Household> Households { get; set; } = new();

    /// <summary>
    /// Gets or sets a value indicating whether a "Profil wechseln" button is injected into the Jellyfin web UI.
    /// </summary>
    public bool InjectWebButton { get; set; } = true;

    /// <summary>
    /// Gets or sets a value indicating whether the profile picker opens automatically when the TV app starts.
    /// </summary>
    public bool ShowOnStartTv { get; set; } = true;

    /// <summary>
    /// Gets or sets a value indicating whether the profile picker opens automatically when the web UI is opened in a browser.
    /// </summary>
    public bool ShowOnStartWeb { get; set; }
}

/// <summary>
/// Ein Haushalt: das Konto, mit dem man sich einloggt, und die Profile, zu denen gewechselt werden darf.
/// </summary>
public class Household
{
    /// <summary>Gets or sets the display name.</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>Gets or sets the Jellyfin user id of the login account.</summary>
    public Guid AccountUserId { get; set; }

    /// <summary>Gets or sets the profiles of this household.</summary>
    public List<HouseholdProfile> Profiles { get; set; } = new();
}

/// <summary>
/// Ein Profil (= ein normaler Jellyfin-Benutzer) innerhalb eines Haushalts.
/// </summary>
public class HouseholdProfile
{
    /// <summary>Gets or sets the Jellyfin user id of the profile.</summary>
    public Guid UserId { get; set; }

    /// <summary>Gets or sets an optional PIN (leer = kein PIN).</summary>
    public string Pin { get; set; } = string.Empty;
}
