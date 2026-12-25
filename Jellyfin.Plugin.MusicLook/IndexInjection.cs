using System.Security.Cryptography;
using System.Text;
using MediaBrowser.Controller;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.MusicLook;

/// <summary>Pure helper that adds the Music Look stylesheet and script to the web client's index.html.</summary>
public static class IndexHtml
{
    private const string Marker = "MusicLook/client.js";

    // Gleiche Logik wie im Kern (musiclook.js): #/music ist immer Musik, #/details nur fuer bekannte Musik-Elemente.
    // Laedt der Kern nicht, faellt die Abdeckung nach 6 Sekunden von selbst weg; sonst entfernt sie der Kern (spaetestens nach 15 s).
    private const string Cloak = "<style>html.ml-cloak{background:#121212!important}"
        + "html.ml-cloak body>*:not(#ml-app):not(#ml-shot):not(script):not(style):not(link){visibility:hidden!important}</style>"
        + "<script>(function(){try{var h=location.hash||'',l=h.toLowerCase(),m=/^#\\/music(\\?|$)/.test(l);"
        + "if(!m&&/^#\\/details\\?/.test(l)){var i=/[?&]id=([0-9a-f-]{32,36})/i.exec(h);"
        + "if(i){var t=JSON.parse(localStorage.getItem('ml.mus1')||'{}');m=!!t[i[1].replace(/-/g,'').toLowerCase()];}}"
        + "if(m){var e=document.documentElement;e.classList.add('ml-cloak');setTimeout(function(){if(!window.MusicLook)e.classList.remove('ml-cloak')},6000);}}catch(x){/* kein Speicher oder defekte Daten: keine Abdeckung */}})();</script>";

    /// <summary>Inserts the tags before the closing body tag. Returns the same instance when nothing changes.</summary>
    /// <param name="html">The original index.html.</param>
    /// <param name="version">Plugin version, used only to bust browser caches.</param>
    /// <returns>The patched html.</returns>
    public static string Inject(string html, string version)
    {
        if (html.Contains(Marker, StringComparison.Ordinal))
        {
            return html;
        }

        var v = Uri.EscapeDataString(version);

        // Relative to /web/ (or <baseurl>/web/), so a configured base URL keeps working.
        // start.js ohne defer: es zeigt sofort den letzten Stand der Seite, waehrend Jellyfin und die App noch laden.
        var tags = "<link rel=\"stylesheet\" href=\"../MusicLook/client.css?v=" + v + "\">"
                 + "<script src=\"../MusicLook/start.js?v=" + v + "\"></script>"
                 + "<script defer src=\"../" + Marker + "?v=" + v + "\"></script>"
                 + "<script defer src=\"../MusicLook/app.js?v=" + v + "\"></script>";
        var index = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        var patched = index < 0 ? html + tags : html.Insert(index, tags);

        // Fruehe Abdeckung: auf bekannten Musik-Seiten blendet ein winziges Script im <head> das alte Layout aus, bis die App steht.
        var head = patched.IndexOf("</head>", StringComparison.OrdinalIgnoreCase);
        return head < 0 ? patched : patched.Insert(head, Cloak);
    }

    /// <summary>Checks whether a request path addresses the web client's start page.</summary>
    /// <param name="path">The request path including a possible base URL.</param>
    /// <returns><c>true</c> for /web/ and /web/index.html.</returns>
    public static bool IsIndexPath(string? path)
    {
        if (string.IsNullOrEmpty(path))
        {
            return false;
        }

        return path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase)
               || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Checks whether a request has to wait until Jellyfin's start is complete.</summary>
    /// <param name="path">The request path including a possible base URL.</param>
    /// <returns><c>true</c> for the start page and everything of this plugin.</returns>
    public static bool NeedsServer(string? path) =>
        IsIndexPath(path) || (path is not null && path.Contains("/MusicLook/", StringComparison.OrdinalIgnoreCase));
}

/// <summary>Adds the middleware in front of Jellyfin's own pipeline.</summary>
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
/// Patches the response of the web client's start page. Only GET requests for /web/ and /web/index.html are
/// touched; everything else passes through unchanged. If anything goes wrong the original page is served.
/// </summary>
public sealed class IndexInjectionMiddleware
{
    private const int MaxPageBytes = 1024 * 1024;

    private static int _reported;

    private readonly RequestDelegate _next;
    private readonly ILogger<IndexInjectionMiddleware> _logger;

    /// <summary>Initializes a new instance of the <see cref="IndexInjectionMiddleware"/> class.</summary>
    /// <param name="next">The next middleware.</param>
    /// <param name="logger">The logger.</param>
    public IndexInjectionMiddleware(RequestDelegate next, ILogger<IndexInjectionMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    /// <summary>Handles one request.</summary>
    /// <param name="context">The http context.</param>
    /// <param name="server">The server application host.</param>
    /// <returns>A task that completes when the response is written.</returns>
    public async Task InvokeAsync(HttpContext context, IServerApplicationHost server)
    {
        // Jellyfin already delivers the start page while it still answers everything else with 503. The page and the files of
        // this plugin therefore wait here until the start is complete.
        if (!server.CoreStartupHasCompleted && IndexHtml.NeedsServer(context.Request.Path.Value))
        {
            try
            {
                await ServerReady.Wait(() => server.CoreStartupHasCompleted, context.RequestAborted).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                return;   // nobody listens any more
            }
        }

        if (!HttpMethods.IsGet(context.Request.Method) || !IndexHtml.IsIndexPath(context.Request.Path.Value))
        {
            await _next(context).ConfigureAwait(false);
            return;
        }

        var request = context.Request;
        var response = context.Response;
        var clientEtag = request.Headers[HeaderNames.IfNoneMatch].ToString();

        // Without these headers the static file middleware always answers with the complete, uncompressed file,
        // which is what we need to patch it. The (tiny) result is sent uncompressed.
        request.Headers.Remove(HeaderNames.AcceptEncoding);
        request.Headers.Remove(HeaderNames.IfNoneMatch);
        request.Headers.Remove(HeaderNames.IfModifiedSince);
        request.Headers.Remove(HeaderNames.IfRange);
        request.Headers.Remove(HeaderNames.Range);

        var original = response.Body;
        using var buffer = new MemoryStream();
        response.Body = buffer;
        try
        {
            await _next(context).ConfigureAwait(false);
        }
        finally
        {
            response.Body = original;
        }

        var body = buffer.ToArray();
        var contentType = response.ContentType ?? string.Empty;
        var patchable = response.StatusCode == StatusCodes.Status200OK
                        && body.Length > 0
                        && body.Length <= MaxPageBytes
                        && contentType.StartsWith("text/html", StringComparison.OrdinalIgnoreCase)
                        && !response.Headers.ContainsKey(HeaderNames.ContentEncoding);

        if (patchable)
        {
            try
            {
                var html = Encoding.UTF8.GetString(body);
                var version = Plugin.Instance?.Version.ToString() ?? "0";
                var patched = IndexHtml.Inject(html, version);
                if (!ReferenceEquals(patched, html))
                {
                    body = Encoding.UTF8.GetBytes(patched);

                    // Selbsttest-Hinweis im Log: einmal pro Serverstart, damit sichtbar ist, dass das Einschleusen greift.
                    if (Interlocked.Exchange(ref _reported, 1) == 0)
                    {
                        _logger.LogInformation("Music Look {Version}: Script in die Web-Oberflaeche eingefuegt ({Path})", version, request.Path.Value);
                    }
                }
                else if (!html.Contains("MusicLook/client.js", StringComparison.Ordinal))
                {
                    _logger.LogWarning("Music Look: index.html konnte nicht angepasst werden (kein </body> gefunden)");
                }
            }
            catch (Exception ex)
            {
                // Die Original-Seite wird ausgeliefert; der Fehler steht im Log.
                _logger.LogWarning(ex, "Music Look: index.html konnte nicht angepasst werden");
            }

            var etag = "\"" + Convert.ToHexString(SHA256.HashData(body), 0, 8).ToLowerInvariant() + "\"";
            response.Headers.Remove(HeaderNames.LastModified);
            response.Headers[HeaderNames.ETag] = etag;
            response.Headers[HeaderNames.CacheControl] = "no-cache";

            if (string.Equals(clientEtag, etag, StringComparison.Ordinal))
            {
                response.StatusCode = StatusCodes.Status304NotModified;
                response.ContentLength = null;
                return;
            }
        }

        if (body.Length > 0)
        {
            response.ContentLength = body.Length;
            await original.WriteAsync(body, context.RequestAborted).ConfigureAwait(false);
        }
    }
}
