package com.autodash.launcher

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.ConcurrentHashMap

/**
 * Exposes downloaded APK updates to the Android package installer via content://
 * URIs on Android 7+ without exposing file:// URIs.
 */
class ApkProvider : ContentProvider() {

    companion object {
        private val files = ConcurrentHashMap<String, File>()

        fun share(context: Context, file: File): Uri {
            val token = "${java.lang.Long.toHexString(System.nanoTime())}.apk"
            files[token] = file
            val authority = "${context.packageName}.apk"
            return Uri.parse("content://$authority/$token")
        }
    }

    override fun onCreate(): Boolean = true

    @Throws(FileNotFoundException::class)
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val segment = uri.lastPathSegment ?: throw FileNotFoundException()
        val file = files[segment] ?: throw FileNotFoundException()
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun getType(uri: Uri): String = "application/vnd.android.package-archive"

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?
    ): Int = 0
}
