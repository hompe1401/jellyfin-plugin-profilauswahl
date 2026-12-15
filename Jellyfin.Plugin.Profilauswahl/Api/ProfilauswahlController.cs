using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net.Mime;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Jellyfin.Plugin.Profilauswahl.Configuration;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Session;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Profilauswahl.Api;

/// <summary>
/// API der Profilauswahl.
/// </summary>
[ApiController]
[Route("Profilauswahl")]
public class ProfilauswahlController : ControllerBase
{
    private const int MaxPinAttempts = 5;
    private static readonly TimeSpan PinLockout = TimeSpan.FromMinutes(5);
    private static readonly ConcurrentDictionary<string, (int Count, DateTime LockedUntil)> PinFailures = new();

    private readonly IUserManager _userManager;
    private readonly ISessionManager _sessionManager;
    private readonly IAuthorizationContext _authContext;
    private readonly ILogger<ProfilauswahlController> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="ProfilauswahlController"/> class.
    /// </summary>
    public ProfilauswahlController(
        IUserManager userManager,
        ISessionManager sessionManager,
        IAuthorizationContext authContext,
        ILogger<ProfilauswahlController> logger)
    {
        _userManager = userManager;
        _sessionManager = sessionManager;
        _authContext = authContext;
        _logger = logger;
    }

    /// <summary>Die Profilauswahl-Seite (Login mit Haushalts-Konto + Profilkacheln).</summary>
    [HttpGet]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Text.Html)]
    public ActionResult GetPage() => Resource("page.html", "text/html; charset=utf-8");

    /// <summary>Script, das den "Profil wechseln"-Knopf in die Jellyfin-Weboberfläche einfügt.</summary>
    [HttpGet("ClientScript")]
    [AllowAnonymous]
    [Produces("application/javascript")]
    public ActionResult GetClientScript() => Resource("client.js", "application/javascript; charset=utf-8");

    /// <summary>Öffentliche Einstellungen für die Clients (Web und TV).</summary>
    [HttpGet("Settings")]
    [AllowAnonymous]
    public ActionResult<ClientSettings> GetSettings()
    {
        var config = Plugin.Instance?.Configuration;
        return new ClientSettings
        {
            ShowOnStartTv = config?.ShowOnStartTv ?? true,
            ShowOnStartWeb = config?.ShowOnStartWeb ?? false,
            Version = typeof(Plugin).Assembly.GetName().Version?.ToString() ?? "1.0.0.0"
        };
    }

    /// <summary>Liefert die Profile des Haushalts, zu dem das angemeldete Konto gehört.</summary>
    [HttpGet("Profiles")]
    [Authorize]
    public async Task<ActionResult<ProfilesResponse>> GetProfiles()
    {
        var (household, accountId) = await GetHouseholdOfCaller().ConfigureAwait(false);
        if (household is null)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "Dieses Konto ist kein Haushalts-Konto. Bitte im Dashboard unter Plugins → Profilauswahl einrichten." });
        }

        var profiles = new List<ProfileDto>();
        foreach (var p in household.Profiles)
        {
            var user = _userManager.GetUserById(p.UserId);
            if (user is null)
            {
                continue;
            }

            profiles.Add(new ProfileDto
            {
                Id = user.Id,
                Name = user.Username,
                HasPin = !string.IsNullOrWhiteSpace(p.Pin),
                HasImage = user.ProfileImage is not null
            });
        }

        var account = _userManager.GetUserById(accountId);
        return new ProfilesResponse
        {
            Household = string.IsNullOrWhiteSpace(household.Name) ? account?.Username ?? "Haushalt" : household.Name,
            Profiles = profiles
        };
    }

    /// <summary>Wechselt in ein Profil: erzeugt ohne Passwort eine Sitzung für den Profil-Benutzer.</summary>
    [HttpPost("Switch")]
    [Authorize]
    public async Task<ActionResult> Switch([FromBody] SwitchRequest request)
    {
        var (household, accountId) = await GetHouseholdOfCaller().ConfigureAwait(false);
        if (household is null)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "Dieses Konto ist kein Haushalts-Konto." });
        }

        var profile = household.Profiles.FirstOrDefault(p => p.UserId == request.UserId);
        if (profile is null)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "Dieses Profil gehört nicht zu deinem Haushalt." });
        }

        var user = _userManager.GetUserById(profile.UserId);
        if (user is null)
        {
            return NotFound(new { message = "Benutzer existiert nicht mehr." });
        }

        if (!string.IsNullOrWhiteSpace(profile.Pin))
        {
            var key = accountId.ToString("N") + ":" + profile.UserId.ToString("N");
            if (PinFailures.TryGetValue(key, out var state) && state.LockedUntil > DateTime.UtcNow)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new { message = "Zu viele falsche PIN-Eingaben. Bitte in ein paar Minuten erneut versuchen." });
            }

            if (!FixedTimeEquals(profile.Pin.Trim(), request.Pin?.Trim() ?? string.Empty))
            {
                var count = (PinFailures.TryGetValue(key, out var s) ? s.Count : 0) + 1;
                PinFailures[key] = count >= MaxPinAttempts
                    ? (0, DateTime.UtcNow.Add(PinLockout))
                    : (count, DateTime.MinValue);
                _logger.LogWarning("Profilauswahl: falsche PIN für Profil {User}.", user.Username);
                return Unauthorized(new { message = "Falsche PIN." });
            }

            PinFailures.TryRemove(key, out _);
        }

        var auth = new AuthenticationRequest
        {
            UserId = user.Id,
            Username = user.Username,
            App = string.IsNullOrWhiteSpace(request.App) ? "Jellyfin Web" : request.App,
            AppVersion = string.IsNullOrWhiteSpace(request.AppVersion) ? "1.0.0" : request.AppVersion,
            DeviceId = string.IsNullOrWhiteSpace(request.DeviceId) ? Guid.NewGuid().ToString("N") : request.DeviceId,
            DeviceName = string.IsNullOrWhiteSpace(request.DeviceName) ? "Web Browser" : request.DeviceName,
            RemoteEndPoint = HttpContext.Connection.RemoteIpAddress?.ToString()
        };

        try
        {
            var result = await _sessionManager.AuthenticateDirect(auth).ConfigureAwait(false);
            _logger.LogInformation("Profilauswahl: Wechsel in Profil {User}.", user.Username);
            return Ok(new SwitchResponse
            {
                AccessToken = result.AccessToken,
                ServerId = result.ServerId,
                UserId = user.Id,
                UserName = user.Username
            });
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Profilauswahl: Wechsel in Profil {User} fehlgeschlagen.", user.Username);
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "Anmeldung für dieses Profil nicht möglich: " + ex.Message });
        }
    }

    private async Task<(Household? Household, Guid AccountId)> GetHouseholdOfCaller()
    {
        var info = await _authContext.GetAuthorizationInfo(HttpContext).ConfigureAwait(false);
        if (!info.IsAuthenticated || info.UserId == Guid.Empty)
        {
            return (null, Guid.Empty);
        }

        var households = Plugin.Instance?.Configuration.Households ?? new List<Household>();
        var household = households.FirstOrDefault(h => h.AccountUserId == info.UserId);
        return (household, info.UserId);
    }

    private static bool FixedTimeEquals(string a, string b)
    {
        var ha = SHA256.HashData(Encoding.UTF8.GetBytes(a));
        var hb = SHA256.HashData(Encoding.UTF8.GetBytes(b));
        return CryptographicOperations.FixedTimeEquals(ha, hb);
    }

    private ActionResult Resource(string name, string contentType)
    {
        var asm = GetType().Assembly;
        var stream = asm.GetManifestResourceStream(typeof(Plugin).Namespace + ".Web." + name);
        if (stream is null)
        {
            return NotFound();
        }

        Response.Headers["Cache-Control"] = "no-cache";
        return File(stream, contentType);
    }
}

/// <summary>Öffentliche Client-Einstellungen.</summary>
public class ClientSettings
{
    /// <summary>Gets or sets a value indicating whether the picker opens when the TV app starts.</summary>
    public bool ShowOnStartTv { get; set; }

    /// <summary>Gets or sets a value indicating whether the picker opens when the web UI is opened.</summary>
    public bool ShowOnStartWeb { get; set; }

    /// <summary>Gets or sets the plugin version.</summary>
    public string Version { get; set; } = string.Empty;
}

/// <summary>Anfrage zum Profilwechsel.</summary>
public class SwitchRequest
{
    /// <summary>Gets or sets the target profile user id.</summary>
    public Guid UserId { get; set; }

    /// <summary>Gets or sets the PIN, if the profile has one.</summary>
    public string? Pin { get; set; }

    /// <summary>Gets or sets the device id the Jellyfin web client uses.</summary>
    public string? DeviceId { get; set; }

    /// <summary>Gets or sets the device name.</summary>
    public string? DeviceName { get; set; }

    /// <summary>Gets or sets the client app name.</summary>
    public string? App { get; set; }

    /// <summary>Gets or sets the client app version.</summary>
    public string? AppVersion { get; set; }
}

/// <summary>Antwort auf einen Profilwechsel.</summary>
public class SwitchResponse
{
    /// <summary>Gets or sets the new access token.</summary>
    public string AccessToken { get; set; } = string.Empty;

    /// <summary>Gets or sets the server id.</summary>
    public string ServerId { get; set; } = string.Empty;

    /// <summary>Gets or sets the profile user id.</summary>
    public Guid UserId { get; set; }

    /// <summary>Gets or sets the profile user name.</summary>
    public string UserName { get; set; } = string.Empty;
}

/// <summary>Profile eines Haushalts.</summary>
public class ProfilesResponse
{
    /// <summary>Gets or sets the household name.</summary>
    public string Household { get; set; } = string.Empty;

    /// <summary>Gets or sets the profiles.</summary>
    public List<ProfileDto> Profiles { get; set; } = new();
}

/// <summary>Ein Profil für die Auswahlseite.</summary>
public class ProfileDto
{
    /// <summary>Gets or sets the user id.</summary>
    public Guid Id { get; set; }

    /// <summary>Gets or sets the name.</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>Gets or sets a value indicating whether a PIN is required.</summary>
    public bool HasPin { get; set; }

    /// <summary>Gets or sets a value indicating whether the user has a profile image.</summary>
    public bool HasImage { get; set; }
}
