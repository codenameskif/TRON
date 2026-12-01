package com.autodash.launcher

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Base64
import android.view.KeyEvent
import org.json.JSONObject
import java.io.ByteArrayOutputStream

class MediaListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        connected = true
        MediaSessionBridge.onServiceConnected(applicationContext)
    }

    override fun onListenerDisconnected() {
        connected = false
        super.onListenerDisconnected()
    }

    companion object {
        @Volatile
        var connected: Boolean = false
            private set
    }
}

object MediaSessionBridge {

    private val lock = Any()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var appContext: Context? = null
    private var msm: MediaSessionManager? = null
    private var currentController: MediaController? = null
    private val watchedControllers = mutableListOf<MediaController>()
    private val watchedCallbacks = mutableListOf<MediaController.Callback>()

    private var cachedArtKey: String? = null
    private var cachedArtBase64: String? = null
    private var lastRebindAttemptMs: Long = 0L
    private var receiverRegistered = false

    // Резервный кэш из broadcast-событий (как NowPlaying в StradaOS)
    private var bcTitle: String? = null
    private var bcArtist: String? = null
    private var bcAlbum: String? = null
    private var bcAppLabel: String? = null
    private var bcPlaying: Boolean = false
    private var bcDurationMs: Long = 0L
    private var bcPosMs: Long = 0L
    private var bcUpdatedAtMs: Long = 0L

    private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { controllers ->
        synchronized(lock) {
            pickControllerLocked(controllers)
        }
    }

    private val broadcastReceiver = object : BroadcastReceiver() {
        @Suppress("DEPRECATION")
        override fun onReceive(context: Context?, intent: Intent?) {
            val action = intent?.action ?: return
            val extras = intent.extras ?: return
            synchronized(lock) {
                if (action == "android.bluetooth.avrcp-controller.profile.action.TRACK_EVENT") {
                    val md = extras.get("android.bluetooth.avrcp-controller.profile.extra.METADATA") as? MediaMetadata
                    if (md != null) {
                        bcTitle = cleanText(md.getString(MediaMetadata.METADATA_KEY_TITLE)) ?: bcTitle
                        bcArtist = cleanText(md.getString(MediaMetadata.METADATA_KEY_ARTIST))
                            ?: cleanText(md.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST))
                            ?: bcArtist
                        bcAlbum = cleanText(md.getString(MediaMetadata.METADATA_KEY_ALBUM)) ?: bcAlbum
                        val d = md.getLong(MediaMetadata.METADATA_KEY_DURATION)
                        if (d > 0) bcDurationMs = d
                    }
                    val ps = extras.get("android.bluetooth.avrcp-controller.profile.extra.PLAYBACK") as? PlaybackState
                    if (ps != null) {
                        bcPlaying = isPlayingState(ps.state)
                        if (ps.position >= 0) bcPosMs = ps.position
                    }
                    bcAppLabel = "Bluetooth"
                    bcUpdatedAtMs = SystemClock.elapsedRealtime()
                    return
                }

                val t = firstStr(extras, "track", "title", "song", "name", "com.maxmpz.audioplayer.TRACK", "TITLE")
                val a = firstStr(extras, "artist", "singer", "ARTIST")
                val al = firstStr(extras, "album", "ALBUM")
                if (t != null) bcTitle = t
                if (a != null) bcArtist = a
                if (al != null) bcAlbum = al

                val playObj = extras.get("playing") ?: extras.get("isPlaying") ?: extras.get("playstate")
                if (playObj is Boolean) bcPlaying = playObj
                else if (playObj is Number) bcPlaying = playObj.toInt() == 1 || playObj.toInt() == 3

                val dur = firstNum(extras, "duration", "length", "total_time", "DURATION")
                if (dur > 0) bcDurationMs = if (dur < 36_000) dur * 1000 else dur
                val pos = firstNum(extras, "position", "playbackPosition", "current_time", "POSITION")
                if (pos >= 0) bcPosMs = if (bcDurationMs >= 36_000 && pos in 1 until 36_000) pos * 1000 else pos

                bcAppLabel = when {
                    action.contains("spotify", true) -> "Spotify"
                    action.contains("maxmpz", true) -> "Poweramp"
                    action.contains("vlc", true) -> "VLC"
                    action.contains("bt", true) || action.contains("bluetooth", true) -> "Bluetooth"
                    else -> "Плеер"
                }
                bcUpdatedAtMs = SystemClock.elapsedRealtime()
            }
        }
    }

    @SuppressLint("UnspecifiedRegisterReceiverFlag")
    fun init(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        if (!receiverRegistered) {
            val filter = IntentFilter().apply {
                listOf(
                    "com.android.music.metachanged",
                    "com.android.music.playstatechanged",
                    "com.spotify.music.metadatachanged",
                    "com.spotify.music.playbackstatechanged",
                    "com.maxmpz.audioplayer.TRACK_CHANGED",
                    "com.maxmpz.audioplayer.STATUS_CHANGED",
                    "org.videolan.vlc.metachanged",
                    "android.bluetooth.avrcp-controller.profile.action.TRACK_EVENT",
                    "com.fyt.bt.music.id3",
                    "com.syu.bt.music.id3",
                    "com.syu.ms.bt.id3"
                ).forEach { addAction(it) }
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    ctx.registerReceiver(broadcastReceiver, filter, Context.RECEIVER_EXPORTED)
                } else {
                    ctx.registerReceiver(broadcastReceiver, filter)
                }
                receiverRegistered = true
            } catch (_: Throwable) {
            }
        }
        startWatching(ctx)
    }

    fun onResume(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        ensureBoundAndWatching(ctx)
    }

    fun onServiceConnected(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        mainHandler.post { startWatching(ctx) }
    }

    fun stop() {
        val ctx = appContext
        if (ctx != null && receiverRegistered) {
            try {
                ctx.unregisterReceiver(broadcastReceiver)
            } catch (_: Throwable) {
            }
            receiverRegistered = false
        }
        synchronized(lock) {
            try {
                msm?.removeOnActiveSessionsChangedListener(sessionsListener)
            } catch (_: Throwable) {
            }
            clearWatchedLocked()
            currentController = null
        }
    }

    fun hasNotificationAccess(context: Context): Boolean {
        val cn = ComponentName(context, MediaListenerService::class.java)
        val enabled = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners"
        ) ?: return false
        return enabled.split(':').any { raw ->
            val parsed = ComponentName.unflattenFromString(raw.trim())
            parsed != null && parsed.packageName == cn.packageName && parsed.className == cn.className
        }
    }

    fun openNotificationListenerSettings(context: Context): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun ensureBoundAndWatching(context: Context) {
        if (!hasNotificationAccess(context)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !MediaListenerService.connected) {
            val now = SystemClock.elapsedRealtime()
            if (now - lastRebindAttemptMs > 10_000L) {
                lastRebindAttemptMs = now
                try {
                    NotificationListenerService.requestRebind(
                        ComponentName(context, MediaListenerService::class.java)
                    )
                } catch (_: Throwable) {
                }
            }
        }
        val needStart = synchronized(lock) { currentController == null }
        if (needStart) {
            startWatching(context)
        }
    }

    private fun startWatching(context: Context): Boolean {
        if (!hasNotificationAccess(context)) return false
        return try {
            val manager = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as? MediaSessionManager
                ?: return false
            val cn = ComponentName(context, MediaListenerService::class.java)
            synchronized(lock) {
                msm = manager
                try {
                    manager.removeOnActiveSessionsChangedListener(sessionsListener)
                } catch (_: Throwable) {
                }
                manager.addOnActiveSessionsChangedListener(sessionsListener, cn, mainHandler)
                pickControllerLocked(manager.getActiveSessions(cn))
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun clearWatchedLocked() {
        for (i in watchedControllers.indices) {
            try {
                watchedControllers[i].unregisterCallback(watchedCallbacks[i])
            } catch (_: Throwable) {
            }
        }
        watchedControllers.clear()
        watchedCallbacks.clear()
    }

    private fun pickControllerLocked(list: List<MediaController>?) {
        clearWatchedLocked()
        if (list.isNullOrEmpty()) {
            currentController = null
            return
        }
        for (mc in list) {
            val cb = object : MediaController.Callback() {
                override fun onPlaybackStateChanged(state: PlaybackState?) {
                    synchronized(lock) {
                        if (isPlaying(mc) && currentController != mc) {
                            currentController = mc
                        }
                    }
                }

                override fun onMetadataChanged(metadata: MediaMetadata?) {
                    synchronized(lock) {
                        if (isPlaying(mc) && currentController != mc) {
                            currentController = mc
                        }
                    }
                }
            }
            try {
                mc.registerCallback(cb, mainHandler)
                watchedControllers.add(mc)
                watchedCallbacks.add(cb)
            } catch (_: Throwable) {
            }
        }
        currentController = list.firstOrNull { isPlaying(it) } ?: list.firstOrNull()
    }

    private fun isPlayingState(s: Int): Boolean =
        s == PlaybackState.STATE_PLAYING ||
            s == PlaybackState.STATE_BUFFERING ||
            s == PlaybackState.STATE_FAST_FORWARDING ||
            s == PlaybackState.STATE_REWINDING

    private fun isPlaying(mc: MediaController?): Boolean {
        val s = mc?.playbackState?.state ?: return false
        return isPlayingState(s)
    }

    fun getActiveMediaStateJson(context: Context): String {
        val ctx = context.applicationContext
        ensureBoundAndWatching(ctx)

        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val isMusicActive = try {
            am?.isMusicActive == true
        } catch (_: Throwable) {
            false
        }
        val hasPerm = hasNotificationAccess(ctx)

        var mc: MediaController?
        synchronized(lock) {
            mc = currentController
            if (hasPerm && (mc == null || !isPlaying(mc))) {
                try {
                    val cn = ComponentName(ctx, MediaListenerService::class.java)
                    val sessions = msm?.getActiveSessions(cn)
                    if (!sessions.isNullOrEmpty()) {
                        val active = sessions.firstOrNull { isPlaying(it) } ?: sessions.firstOrNull()
                        if (active != null && active != mc) {
                            pickControllerLocked(sessions)
                            mc = currentController
                        }
                    }
                } catch (_: Throwable) {
                }
            }
        }

        val json = JSONObject()
        json.put("hasPermission", hasPerm)
        json.put("isMusicActive", isMusicActive)

        val activeController = mc
        if (activeController == null) {
            synchronized(lock) {
                val freshBc = bcTitle != null && SystemClock.elapsedRealtime() - bcUpdatedAtMs < 600_000L
                if (freshBc && (isMusicActive || bcPlaying)) {
                    json.put("hasSession", true)
                    json.put("playing", isMusicActive || bcPlaying)
                    json.put("appLabel", bcAppLabel ?: "Плеер")
                    json.put("title", bcTitle)
                    if (!bcArtist.isNullOrEmpty()) json.put("artist", bcArtist)
                    if (!bcAlbum.isNullOrEmpty()) json.put("album", bcAlbum)
                    json.put("durationSec", if (bcDurationMs > 0) bcDurationMs / 1000.0 else 0.0)
                    json.put("positionSec", if (bcPosMs >= 0) bcPosMs / 1000.0 else 0.0)
                    return json.toString()
                }
            }
            json.put("hasSession", false)
            json.put("playing", false)
            json.put("durationSec", 0)
            json.put("positionSec", 0)
            return json.toString()
        }

        val meta = activeController.metadata
        val state = activeController.playbackState
        val pkg = activeController.packageName ?: ""
        val appLabel = try {
            val pm = ctx.packageManager
            pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
        } catch (_: Throwable) {
            pkg
        }

        val title = firstNonBlank(
            meta?.getString(MediaMetadata.METADATA_KEY_TITLE),
            meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
        )
        val artist = firstNonBlank(
            meta?.getString(MediaMetadata.METADATA_KEY_ARTIST),
            meta?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST),
            meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
        )
        val album = firstNonBlank(meta?.getString(MediaMetadata.METADATA_KEY_ALBUM))

        val durMs = meta?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L
        var posMs = state?.position ?: 0L
        val playing = isPlaying(activeController)
        if (playing && posMs >= 0L && state != null && state.lastPositionUpdateTime > 0L) {
            val delta = SystemClock.elapsedRealtime() - state.lastPositionUpdateTime
            if (delta in 1..60_000) {
                val speed = if (state.playbackSpeed > 0f) state.playbackSpeed else 1f
                posMs += (delta * speed).toLong()
            }
        }
        if (durMs > 0 && posMs > durMs) posMs = durMs
        if (posMs < 0) posMs = 0

        val artKey = "$pkg|$title|$artist|$album"
        val art = synchronized(lock) {
            if (artKey == cachedArtKey) {
                cachedArtBase64
            } else {
                val bmp = meta?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
                    ?: meta?.getBitmap(MediaMetadata.METADATA_KEY_ART)
                    ?: meta?.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
                cachedArtKey = artKey
                cachedArtBase64 = bmp?.let { encodeBitmapBase64(it) }
                cachedArtBase64
            }
        }

        json.put("hasSession", true)
        json.put("playing", playing)
        json.put("packageName", pkg)
        json.put("appLabel", appLabel)
        if (!title.isNullOrEmpty()) json.put("title", title)
        if (!artist.isNullOrEmpty()) json.put("artist", artist)
        if (!album.isNullOrEmpty()) json.put("album", album)
        if (!art.isNullOrEmpty()) json.put("art", art)
        json.put("durationSec", if (durMs > 0) durMs / 1000.0 else 0.0)
        json.put("positionSec", posMs / 1000.0)
        return json.toString()
    }

    fun control(context: Context, action: String): Boolean {
        val mc = synchronized(lock) { currentController }
        if (mc != null) {
            val tc = mc.transportControls
            when (action) {
                "play" -> tc.play()
                "pause" -> tc.pause()
                "toggle" -> if (isPlaying(mc)) tc.pause() else tc.play()
                "next" -> tc.skipToNext()
                "prev" -> tc.skipToPrevious()
                else -> return false
            }
            return true
        }
        val keyCode = when (action) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "toggle" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            else -> return false
        }
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
        val now = SystemClock.uptimeMillis()
        am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
        am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0))
        return true
    }

    fun seekTo(positionSec: Double): Boolean {
        val mc = synchronized(lock) { currentController } ?: return false
        mc.transportControls.seekTo((positionSec * 1000.0).toLong().coerceAtLeast(0L))
        return true
    }

    fun openActiveApp(context: Context): Boolean {
        val pkg = synchronized(lock) { currentController?.packageName } ?: return false
        return try {
            val intent = context.packageManager.getLaunchIntentForPackage(pkg)?.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            } ?: return false
            context.startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun firstNonBlank(vararg values: String?): String? =
        values.firstOrNull { !it.isNullOrBlank() }?.trim()

    private fun cleanText(s: String?): String? {
        val t = s?.trim().orEmpty()
        return if (t.isEmpty() || t.equals("Not Provided", true) || t.equals("unknown", true)) null else t
    }

    private fun firstStr(b: Bundle, vararg keys: String): String? {
        for (k in keys) {
            val v = cleanText(b.getString(k))
            if (v != null) return v
        }
        return null
    }

    @Suppress("DEPRECATION")
    private fun firstNum(b: Bundle, vararg keys: String): Long {
        for (k in keys) {
            val v = b.get(k)
            if (v is Number) return v.toLong()
            if (v is String) v.trim().toLongOrNull()?.let { return it }
        }
        return -1L
    }

    private fun encodeBitmapBase64(src: Bitmap): String? {
        return try {
            val maxSide = 256
            val scale = minOf(maxSide.toFloat() / src.width, maxSide.toFloat() / src.height, 1f)
            val bmp = if (scale < 1f) {
                Bitmap.createScaledBitmap(
                    src,
                    (src.width * scale).toInt().coerceAtLeast(1),
                    (src.height * scale).toInt().coerceAtLeast(1),
                    true
                )
            } else src
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, 78, out)
            if (bmp != src) bmp.recycle()
            "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        } catch (_: Throwable) {
            null
        }
    }
}
