package com.postdelegate.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class SessionStore(context: Context) {
    private val preferences = context.getSharedPreferences("native_session", Context.MODE_PRIVATE)

    fun read(): String? = readRecord("session")
    fun readPendingSignIn(): String? = readRecord("pending_sign_in")
    fun readWorkspace(): String? = readRecord("workspace")
    fun readPendingConnect(): String? = readRecord("pending_connect")

    private fun readRecord(record: String): String? {
        val data = preferences.getString(record, null) ?: return null
        return runCatching {
            val bytes = Base64.decode(data, Base64.NO_WRAP)
            require(bytes.size > IV_BYTES)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            val key = loadKey(false) ?: error("Missing session key")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, IV_BYTES)))
            cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES).toString(Charsets.UTF_8)
        }.getOrElse {
            clearRecord(record)
            null
        }
    }

    fun write(session: String) { writeRecord("session", session) }
    fun writeWorkspace(id: String) { writeRecord("workspace", id) }
    fun writePendingSignIn(request: String) {
        if (!writeRecord("pending_sign_in", request)) {
            throw ApiException(0, "Couldn’t start secure browser sign-in on this device.")
        }
    }

    fun writePendingConnect(request: String) {
        if (!writeRecord("pending_connect", request)) {
            throw ApiException(0, "Couldn’t start a secure connection on this device.")
        }
    }

    private fun writeRecord(record: String, value: String): Boolean {
        val saved = runCatching {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, loadKey(true))
            val packed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            preferences.edit().putString(record, Base64.encodeToString(packed, Base64.NO_WRAP)).commit()
        }.getOrDefault(false)
        if (!saved) clearRecord(record)
        return saved
    }

    fun clear() = clearRecord("session")
    fun clearPendingSignIn() = clearRecord("pending_sign_in")
    fun clearWorkspace() = clearRecord("workspace")
    fun clearPendingConnect() = clearRecord("pending_connect")

    private fun clearRecord(record: String) {
        preferences.edit().remove(record).apply()
    }

    private fun loadKey(create: Boolean): SecretKey? {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val key = store.getKey(KEY_ALIAS, null) as? SecretKey
        if (key != null || !create) return key

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private companion object {
        const val KEY_ALIAS = "PostDelegateSession"
        const val IV_BYTES = 12
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
