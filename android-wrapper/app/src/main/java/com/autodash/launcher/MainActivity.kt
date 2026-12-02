package com.autodash.launcher

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.location.LocationManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.telephony.PhoneStateListener
import android.telephony.SignalStrength
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    @Volatile private var cachedGsmLevel: Int = -1
    private var legacyPhoneListener: PhoneStateListener? = null
    private var telephonyCallback: Any? = null

    private val isDownloadingApk = AtomicBoolean(false)
    @Volatile private var apkUpdateState: String = "idle"
    @Volatile private var apkUpdateProgress: Int = 0
    @Volatile private var apkDownloadedBytes: Long = 0L
    @Volatile private var apkTotalBytes: Long = 0L
    @Volatile private var apkUpdateVersion: String = ""
    @Volatile private var apkUpdateError: String = ""

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        val data = result.data
        val uris = mutableListOf<Uri>()
        if (result.resultCode == RESULT_OK && data != null) {
            val clipData = data.clipData
            if (clipData != null) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i)?.uri?.let { uris.add(it) }
                }
            } else {
                data.data?.let { uris.add(it) }
            }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* Permissions handled gracefully at runtime */ }

    private val assetLoader: WebViewAssetLoader by lazy {
        WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    @SuppressLint("SetJavaScriptEnabled", "SourceLockedOrientationActivity")
    override fun onCreate(savedInstanceState: Bundle?) {
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        super.onCreate(savedInstanceState)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#1c1e27"))
            overScrollMode = View.OVER_SCROLL_NEVER
            isHorizontalScrollBarEnabled = false
            isVerticalScrollBarEnabled = false
        }
        setContentView(webView)
        applyImmersiveFullscreen()

        @Suppress("DEPRECATION")
        window.decorView.setOnSystemUiVisibilityChangeListener { visibility ->
            if ((visibility and View.SYSTEM_UI_FLAG_FULLSCREEN) == 0) {
                applyImmersiveFullscreen()
            }
        }

        configureWebView()
        MediaSessionBridge.init(this)
        requestRuntimePermissionsIfNeeded()
        registerSignalStrengthMonitor()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (this@MainActivity::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                }
            }
        })

        webView.loadUrl("https://appassets.androidplatform.net/index.html")
    }

    override fun onResume() {
        super.onResume()
        applyImmersiveFullscreen()
        MediaSessionBridge.onResume(this)
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        unregisterSignalStrengthMonitor()
        MediaSessionBridge.stop()
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyImmersiveFullscreen()
        }
    }

    private fun applyImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)

        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())

        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                )
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = 100
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
            allowFileAccess = true
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(AndroidLauncherBridge(), "AndroidLauncher")

        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            if (url.isNullOrBlank()) return@setDownloadListener
            val lowerUrl = url.lowercase()
            val isApk = mimeType.equals("application/vnd.android.package-archive", ignoreCase = true) ||
                lowerUrl.contains(".apk") ||
                (contentDisposition?.lowercase()?.contains(".apk") == true)
            if (isApk && isTrustedGithubApkUrl(url)) {
                if (!canInstallPackagesCompat()) {
                    openUnknownAppsSettingsInternal()
                } else {
                    startNativeApkDownload(url, "")
                }
            } else {
                openExternalBrowserInternal(url)
            }
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)
        ) {
            ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(
                object : ServiceWorkerClientCompat() {
                    override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? {
                        return assetLoader.shouldInterceptRequest(request.url)
                    }
                }
            )
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url.toString()
                val scheme = request.url.scheme?.lowercase() ?: return false
                if (request.url.host == "appassets.androidplatform.net") {
                    return false
                }
                if (scheme == "http" || scheme == "https") {
                    return false
                }
                return try {
                    val intent = if (scheme == "intent") {
                        Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                    } else {
                        Intent(Intent.ACTION_VIEW, request.url)
                    }
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(intent)
                    true
                } catch (_: Exception) {
                    true
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                callback?.invoke(origin, true, false)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                runOnUiThread {
                    request?.grant(request.resources)
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                return try {
                    val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        type = "*/*"
                        addCategory(Intent.CATEGORY_OPENABLE)
                    }
                    if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }
    }

    private fun canInstallPackagesCompat(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                packageManager.canRequestPackageInstalls()
            } catch (_: Exception) {
                false
            }
        } else {
            true
        }
    }

    private fun openUnknownAppsSettingsInternal(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:$packageName")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
            true
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    private fun openExternalBrowserInternal(url: String): Boolean {
        val uri = try {
            Uri.parse(url.trim())
        } catch (_: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return false
        return try {
            val intent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun isTrustedGithubApkUrl(rawUrl: String): Boolean {
        return try {
            val uri = Uri.parse(rawUrl.trim())
            val scheme = uri.scheme?.lowercase()
            val host = uri.host?.lowercase()
            val path = uri.path ?: ""
            scheme == "https" &&
                host == "github.com" &&
                path.startsWith("/codenameskif/TRON/releases/")
        } catch (_: Exception) {
            false
        }
    }

    private fun isAllowedRedirectHost(host: String): Boolean {
        val h = host.lowercase()
        return h == "github.com" ||
            h == "codeload.github.com" ||
            h == "objects.githubusercontent.com" ||
            h == "release-assets.githubusercontent.com" ||
            h.endsWith(".githubusercontent.com")
    }

    private fun startNativeApkDownload(apkUrl: String, versionLabel: String): Boolean {
        if (!isTrustedGithubApkUrl(apkUrl)) {
            apkUpdateState = "error"
            apkUpdateError = "Недоверенный URL загрузки APK"
            return false
        }
        if (!canInstallPackagesCompat()) {
            apkUpdateState = "permission_required"
            apkUpdateError = "Разрешите установку из неизвестных источников в настройках Android"
            openUnknownAppsSettingsInternal()
            return false
        }
        if (!isDownloadingApk.compareAndSet(false, true)) {
            return true
        }

        apkUpdateState = "downloading"
        apkUpdateProgress = 0
        apkDownloadedBytes = 0L
        apkTotalBytes = 0L
        apkUpdateVersion = versionLabel.trim()
        apkUpdateError = ""

        Thread {
            val targetDir = getExternalFilesDir(null) ?: filesDir
            val partFile = File(targetDir, "tron-update.apk.part")
            val finalFile = File(targetDir, "tron-update.apk")
            try {
                targetDir.listFiles()?.forEach { f ->
                    if (f.name.startsWith("tron-update") && f.name.endsWith(".apk")) {
                        f.delete()
                    }
                }
                if (partFile.exists()) partFile.delete()

                var currentUrl = URL(apkUrl.trim())
                var conn: HttpURLConnection? = null
                var redirects = 0
                while (true) {
                    conn = (currentUrl.openConnection() as HttpURLConnection).apply {
                        connectTimeout = 15000
                        readTimeout = 30000
                        instanceFollowRedirects = false
                        setRequestProperty("User-Agent", "TRON-Launcher/${BuildConfig.VERSION_NAME}")
                    }
                    val code = conn.responseCode
                    if (code in listOf(301, 302, 303, 307, 308)) {
                        val loc = conn.getHeaderField("Location")
                        conn.disconnect()
                        if (loc.isNullOrBlank() || redirects >= 6) {
                            throw IllegalStateException("Слишком много перенаправлений при загрузке")
                        }
                        val nextUrl = URL(currentUrl, loc)
                        if (nextUrl.protocol.lowercase() != "https" || !isAllowedRedirectHost(nextUrl.host)) {
                            throw IllegalStateException("Недопустимый адрес перенаправления: ${nextUrl.host}")
                        }
                        currentUrl = nextUrl
                        redirects++
                        continue
                    }
                    if (code !in 200..299) {
                        conn.disconnect()
                        throw IllegalStateException("Ошибка сервера при скачивании APK ($code)")
                    }
                    break
                }

                val activeConn = conn ?: throw IllegalStateException("Нет HTTP-соединения")
                try {
                    val contentLen = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        activeConn.contentLengthLong
                    } else {
                        activeConn.contentLength.toLong()
                    }
                    apkTotalBytes = if (contentLen > 0) contentLen else 0L

                    activeConn.inputStream.use { input ->
                        FileOutputStream(partFile).use { output ->
                            val buf = ByteArray(16 * 1024)
                            var totalRead = 0L
                            while (true) {
                                val read = input.read(buf)
                                if (read <= 0) break
                                output.write(buf, 0, read)
                                totalRead += read
                                apkDownloadedBytes = totalRead
                                if (contentLen > 0) {
                                    apkUpdateProgress = ((totalRead * 100L) / contentLen).toInt().coerceIn(0, 99)
                                }
                            }
                            output.flush()
                        }
                    }
                } finally {
                    activeConn.disconnect()
                }

                if (!partFile.exists() || partFile.length() <= 0L) {
                    throw IllegalStateException("Скачанный файл пуст")
                }
                if (finalFile.exists()) finalFile.delete()
                if (!partFile.renameTo(finalFile)) {
                    partFile.copyTo(finalFile, overwrite = true)
                    partFile.delete()
                }

                apkUpdateState = "verifying"
                apkUpdateProgress = 100

                val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    packageManager.getPackageArchiveInfo(
                        finalFile.absolutePath,
                        PackageManager.PackageInfoFlags.of(0L)
                    )
                } else {
                    @Suppress("DEPRECATION")
                    packageManager.getPackageArchiveInfo(finalFile.absolutePath, 0)
                }
                if (pkgInfo == null) {
                    throw IllegalStateException("Скачанный файл повреждён или не является APK")
                }
                if (pkgInfo.packageName != packageName) {
                    throw IllegalStateException("APK принадлежит другому пакету: ${pkgInfo.packageName}")
                }

                apkUpdateState = "installing"
                val contentUri = ApkProvider.share(this@MainActivity, finalFile)
                runOnUiThread {
                    launchApkInstaller(contentUri)
                }
            } catch (e: Exception) {
                if (partFile.exists()) partFile.delete()
                if (finalFile.exists()) finalFile.delete()
                apkUpdateState = "error"
                apkUpdateError = e.message?.takeIf { it.isNotBlank() } ?: "Не удалось скачать APK"
            } finally {
                isDownloadingApk.set(false)
            }
        }.start()

        return true
    }

    private fun launchApkInstaller(contentUri: Uri) {
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(contentUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            startActivity(viewIntent)
        } catch (_: ActivityNotFoundException) {
            try {
                @Suppress("DEPRECATION")
                val installIntent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
                    data = contentUri
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(installIntent)
            } catch (e: Exception) {
                apkUpdateState = "error"
                apkUpdateError = e.message?.takeIf { it.isNotBlank() }
                    ?: "Не удалось открыть системный установщик Android"
            }
        } catch (e: Exception) {
            apkUpdateState = "error"
            apkUpdateError = e.message?.takeIf { it.isNotBlank() }
                ?: "Не удалось открыть системный установщик Android"
        }
    }

    private fun requestRuntimePermissionsIfNeeded() {
        val needed = mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.READ_PHONE_STATE
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            needed.add(Manifest.permission.BLUETOOTH_CONNECT)
            needed.add(Manifest.permission.BLUETOOTH_SCAN)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            permissionLauncher.launch(missing.toTypedArray())
        }
    }

    @Suppress("DEPRECATION")
    private fun registerSignalStrengthMonitor() {
        try {
            val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                tm.signalStrength?.level?.let { cachedGsmLevel = it.coerceIn(0, 4) }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val cb = object : TelephonyCallback(), TelephonyCallback.SignalStrengthsListener {
                    override fun onSignalStrengthsChanged(signalStrength: SignalStrength) {
                        cachedGsmLevel = signalStrength.level.coerceIn(0, 4)
                    }
                }
                tm.registerTelephonyCallback(mainExecutor, cb)
                telephonyCallback = cb
            } else {
                val listener = object : PhoneStateListener() {
                    @Deprecated("Deprecated in Java")
                    override fun onSignalStrengthsChanged(signalStrength: SignalStrength?) {
                        if (signalStrength != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            cachedGsmLevel = signalStrength.level.coerceIn(0, 4)
                        }
                    }
                }
                tm.listen(listener, PhoneStateListener.LISTEN_SIGNAL_STRENGTHS)
                legacyPhoneListener = listener
            }
        } catch (_: Exception) {
            // ignore on devices without telephony
        }
    }

    @Suppress("DEPRECATION")
    private fun unregisterSignalStrengthMonitor() {
        try {
            val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val cb = telephonyCallback as? TelephonyCallback
                if (cb != null) tm.unregisterTelephonyCallback(cb)
                telephonyCallback = null
            } else {
                legacyPhoneListener?.let { tm.listen(it, PhoneStateListener.LISTEN_NONE) }
                legacyPhoneListener = null
            }
        } catch (_: Exception) {
            // ignore
        }
    }

    inner class AndroidLauncherBridge {

        @JavascriptInterface
        fun getInstalledApps(): String {
            val pm = packageManager
            val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
                addCategory(Intent.CATEGORY_LAUNCHER)
            }
            val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(
                    mainIntent,
                    PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong())
                )
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(mainIntent, PackageManager.MATCH_ALL)
            }

            val arr = JSONArray()
            val seen = HashSet<String>()
            val selfPkg = this@MainActivity.packageName
            for (info in resolved) {
                val pkg = info.activityInfo?.packageName ?: continue
                if (pkg == selfPkg || !seen.add(pkg)) continue
                val label = info.loadLabel(pm)?.toString()?.trim().orEmpty().ifEmpty { pkg }
                val iconB64 = try {
                    drawableToBase64(info.loadIcon(pm))
                } catch (_: Exception) {
                    ""
                }
                val item = JSONObject().apply {
                    put("packageName", pkg)
                    put("label", label)
                    if (iconB64.isNotEmpty()) {
                        put("icon", iconB64)
                    }
                }
                arr.put(item)
            }
            return arr.toString()
        }

        @JavascriptInterface
        fun launchApp(packageName: String): Boolean {
            return try {
                val intent = packageManager.getLaunchIntentForPackage(packageName) ?: return false
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun openSystemSettings() {
            openSettingsAction(Settings.ACTION_SETTINGS)
        }

        @JavascriptInterface
        fun openWifiSettings() {
            openSettingsAction(Settings.ACTION_WIFI_SETTINGS, Settings.ACTION_SETTINGS)
        }

        @JavascriptInterface
        fun openBluetoothSettings() {
            openSettingsAction(Settings.ACTION_BLUETOOTH_SETTINGS, Settings.ACTION_SETTINGS)
        }

        @JavascriptInterface
        fun openHotspotSettings() {
            val intent = Intent().apply {
                setClassName(
                    "com.android.settings",
                    "com.android.settings.TetherSettings"
                )
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                startActivity(intent)
            } catch (_: Exception) {
                openSettingsAction(Settings.ACTION_WIRELESS_SETTINGS, Settings.ACTION_SETTINGS)
            }
        }

        @JavascriptInterface
        fun openNetworkSettings() {
            openSettingsAction(Settings.ACTION_WIRELESS_SETTINGS, Settings.ACTION_SETTINGS)
        }

        @JavascriptInterface
        fun openHomeChooser() {
            if (!openSettingsAction(Settings.ACTION_HOME_SETTINGS)) {
                try {
                    val intent = Intent(Intent.ACTION_MAIN).apply {
                        addCategory(Intent.CATEGORY_HOME)
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    }
                    startActivity(Intent.createChooser(intent, "Выбрать лаунчер"))
                } catch (_: Exception) {
                    openSystemSettings()
                }
            }
        }

        @JavascriptInterface
        fun setBrightness(percent: Int) {
            val clamped = percent.coerceIn(10, 100)
            runOnUiThread {
                val lp = window.attributes
                lp.screenBrightness = clamped / 100f
                window.attributes = lp
            }
        }

        @JavascriptInterface
        fun setVolume(percent: Int) {
            val clamped = percent.coerceIn(0, 100)
            try {
                val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
                val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                val target = ((clamped / 100f) * maxVol).toInt().coerceIn(0, maxVol)
                am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
            } catch (_: Exception) {
                // ignore
            }
        }

        @Suppress("DEPRECATION")
        @JavascriptInterface
        fun getDeviceStatus(): String {
            val obj = JSONObject()
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val wifiEnabled = try {
                wm?.isWifiEnabled == true
            } catch (_: Exception) {
                false
            }
            var wifiConnected = false
            var wifiLevel = 0
            var cellularConnected = false
            var dataActive = false
            var netType = "Оффлайн"

            try {
                val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                if (cm != null) {
                    val active = cm.activeNetwork
                    val activeCaps = if (active != null) cm.getNetworkCapabilities(active) else null
                    val allNets = cm.allNetworks
                    for (net in allNets) {
                        val caps = cm.getNetworkCapabilities(net) ?: continue
                        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                            wifiConnected = true
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                val ss = caps.signalStrength
                                if (ss != Int.MIN_VALUE) {
                                    wifiLevel = WifiManager.calculateSignalLevel(ss, 5).coerceIn(0, 4)
                                }
                            }
                        }
                        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                            cellularConnected = true
                        }
                    }

                    if (wifiConnected && wifiLevel == 0 && wm != null) {
                        try {
                            val rssi = wm.connectionInfo?.rssi ?: -127
                            if (rssi > -127 && rssi < 0) {
                                wifiLevel = WifiManager.calculateSignalLevel(rssi, 5).coerceIn(0, 4)
                            }
                        } catch (_: Exception) {
                            // ignore
                        }
                    }

                    if (activeCaps != null) {
                        dataActive = activeCaps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                            (Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
                                activeCaps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ||
                                wifiConnected ||
                                cellularConnected)
                        netType = when {
                            activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
                            activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> readCellularLabel()
                            activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ETH"
                            else -> "Онлайн"
                        }
                    }
                }
            } catch (_: Exception) {
                // ignore
            }

            val tm = try {
                getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            } catch (_: Exception) {
                null
            }
            val gsmSimReady = try {
                tm?.simState == TelephonyManager.SIM_STATE_READY
            } catch (_: Exception) {
                false
            }
            val gsmOperator = try {
                tm?.networkOperatorName?.trim().orEmpty()
            } catch (_: Exception) {
                ""
            }
            val gsmType = if (gsmSimReady || cellularConnected) readCellularLabel() else ""
            val gsmLevel = try {
                val liveLevel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    tm?.signalStrength?.level
                } else {
                    null
                }
                when {
                    liveLevel != null && liveLevel in 0..4 -> liveLevel
                    cachedGsmLevel in 0..4 -> cachedGsmLevel
                    cellularConnected -> 2
                    else -> -1
                }
            } catch (_: Exception) {
                if (cachedGsmLevel in 0..4) cachedGsmLevel else -1
            }
            val cellularDataEnabled = try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    tm?.isDataEnabled == true
                } else {
                    cellularConnected
                }
            } catch (_: Exception) {
                cellularConnected
            }

            if (netType == "Оффлайн" && cellularDataEnabled && gsmSimReady && gsmType.isNotEmpty()) {
                netType = gsmType
            }

            var btOn = false
            var btConnected = false
            try {
                val bm = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                val adapter = bm?.adapter
                btOn = adapter?.isEnabled == true
                if (btOn && adapter != null) {
                    val hasA2dp = adapter.getProfileConnectionState(BluetoothProfile.A2DP) == BluetoothProfile.STATE_CONNECTED
                    val hasHeadset = adapter.getProfileConnectionState(BluetoothProfile.HEADSET) == BluetoothProfile.STATE_CONNECTED
                    val hasGatt = try {
                        bm.getConnectedDevices(BluetoothProfile.GATT).isNotEmpty()
                    } catch (_: Exception) {
                        false
                    }
                    btConnected = hasA2dp || hasHeadset || hasGatt
                }
            } catch (_: Exception) {
                // ignore
            }

            val hotspotOn = try {
                val method = wm?.javaClass?.getDeclaredMethod("isWifiApEnabled")
                method?.isAccessible = true
                (method?.invoke(wm) as? Boolean) == true
            } catch (_: Exception) {
                false
            }

            val gpsEnabled = try {
                val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    lm?.isLocationEnabled == true
                } else {
                    lm?.isProviderEnabled(LocationManager.GPS_PROVIDER) == true
                }
            } catch (_: Exception) {
                false
            }

            val batteryPct = try {
                val bm = getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
                bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
            } catch (_: Exception) {
                -1
            }

            obj.put("wifi", wifiConnected || wifiEnabled)
            obj.put("wifiEnabled", wifiEnabled)
            obj.put("wifiConnected", wifiConnected)
            obj.put("wifiLevel", wifiLevel)
            obj.put("bluetooth", btOn)
            obj.put("btConnected", btConnected)
            obj.put("networkType", netType)
            obj.put("gsmConnected", gsmSimReady || cellularConnected)
            obj.put("gsmLevel", gsmLevel)
            obj.put("gsmType", gsmType)
            obj.put("gsmOperator", gsmOperator)
            obj.put("cellularData", cellularDataEnabled || cellularConnected)
            obj.put("dataActive", dataActive)
            obj.put("hotspot", hotspotOn)
            obj.put("gpsEnabled", gpsEnabled)
            if (batteryPct in 0..100) {
                obj.put("batteryPct", batteryPct)
            }
            return obj.toString()
        }

        @JavascriptInterface
        fun getAppVersion(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun canInstallPackages(): Boolean = canInstallPackagesCompat()

        @JavascriptInterface
        fun openInstallUnknownAppsSettings(): Boolean = openUnknownAppsSettingsInternal()

        @JavascriptInterface
        fun startApkUpdateDownload(apkUrl: String, versionLabel: String): Boolean =
            startNativeApkDownload(apkUrl, versionLabel)

        @JavascriptInterface
        fun getApkUpdateStatus(): String {
            return JSONObject().apply {
                put("state", apkUpdateState)
                put("progress", apkUpdateProgress)
                put("downloadedBytes", apkDownloadedBytes)
                put("totalBytes", apkTotalBytes)
                put("version", apkUpdateVersion)
                put("error", apkUpdateError)
            }.toString()
        }

        @JavascriptInterface
        fun openExternalUrl(url: String): Boolean = openExternalBrowserInternal(url)

        @JavascriptInterface
        fun getActiveMediaState(): String =
            MediaSessionBridge.getActiveMediaStateJson(this@MainActivity)

        @JavascriptInterface
        fun controlActiveMedia(action: String): Boolean =
            MediaSessionBridge.control(this@MainActivity, action)

        @JavascriptInterface
        fun seekActiveMedia(positionSec: Double): Boolean =
            MediaSessionBridge.seekTo(positionSec)

        @JavascriptInterface
        fun openActiveMediaApp(): Boolean =
            MediaSessionBridge.openActiveApp(this@MainActivity)

        @JavascriptInterface
        fun openMediaListenerSettings(): Boolean =
            MediaSessionBridge.openNotificationListenerSettings(this@MainActivity)

        private fun openSettingsAction(primary: String, fallback: String? = null): Boolean {
            return try {
                val intent = Intent(primary).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (_: Exception) {
                if (fallback != null) {
                    try {
                        startActivity(Intent(fallback).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        true
                    } catch (_: Exception) {
                        false
                    }
                } else {
                    false
                }
            }
        }

        @Suppress("MissingPermission", "DEPRECATION")
        private fun readCellularLabel(): String {
            return try {
                val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return "LTE"
                val netType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    tm.dataNetworkType
                } else {
                    tm.networkType
                }
                when (netType) {
                    TelephonyManager.NETWORK_TYPE_NR -> "5G"
                    TelephonyManager.NETWORK_TYPE_LTE -> "LTE"
                    TelephonyManager.NETWORK_TYPE_HSDPA,
                    TelephonyManager.NETWORK_TYPE_HSUPA,
                    TelephonyManager.NETWORK_TYPE_HSPA,
                    TelephonyManager.NETWORK_TYPE_HSPAP,
                    TelephonyManager.NETWORK_TYPE_UMTS,
                    TelephonyManager.NETWORK_TYPE_TD_SCDMA -> "3G"
                    TelephonyManager.NETWORK_TYPE_GPRS,
                    TelephonyManager.NETWORK_TYPE_EDGE,
                    TelephonyManager.NETWORK_TYPE_CDMA,
                    TelephonyManager.NETWORK_TYPE_1xRTT -> "2G"
                    else -> "LTE"
                }
            } catch (_: Exception) {
                "LTE"
            }
        }

        private fun drawableToBase64(drawable: Drawable): String {
            val size = 72
            val bitmap = if (drawable is BitmapDrawable && drawable.bitmap != null) {
                Bitmap.createScaledBitmap(drawable.bitmap, size, size, true)
            } else {
                Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).also { bmp ->
                    val canvas = Canvas(bmp)
                    drawable.setBounds(0, 0, canvas.width, canvas.height)
                    drawable.draw(canvas)
                }
            }
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 90, out)
            return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        }
    }
}
