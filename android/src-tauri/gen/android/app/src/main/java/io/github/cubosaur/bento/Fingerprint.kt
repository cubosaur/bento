package io.github.cubosaur.bento

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The fingerprint of the phone as a way into the journal (bentoAndroid.finger; the page:
 * src/plugins/journal/finger.ts). The page gives a short text (the secret the server made for
 * this phone); it is kept encrypted with a key of the Android Keystore that only a fingerprint
 * (or a face of the strong kind) releases, and given back after one. Nothing of it leaves the
 * phone but to the page of Bento that asked; a new fingerprint added to the phone ends the key
 * ("gone": the PIN is the way in, and the person turns Fingerprint on again).
 *
 * No permission asks the person anything: the question for the fingerprint is the one of Android.
 */
object Fingerprint {
  private const val KEY = "bento.journal.finger"
  private const val PREFS = "bento.journal"
  private const val STORE = "AndroidKeyStore"
  private const val MODE = "AES/GCM/NoPadding"
  private const val STRONG = BiometricManager.Authenticators.BIOMETRIC_STRONG

  /** "yes": a fingerprint is set up; "none": the phone can, none is set up; "no": it cannot. */
  fun can(c: Context): String = when (BiometricManager.from(c).canAuthenticate(STRONG)) {
    BiometricManager.BIOMETRIC_SUCCESS -> "yes"
    BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none"
    else -> "no"
  }

  private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun newKey(): SecretKey {
    val spec = KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      // Every use of the key needs a fingerprint, and a new one on the phone ends it.
      .setUserAuthenticationRequired(true)
      .setInvalidatedByBiometricEnrollment(true)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply { init(spec.build()) }.generateKey()
  }

  /** Forget the key and what it guards. */
  fun forget(c: Context) {
    try {
      KeyStore.getInstance(STORE).apply { load(null) }.deleteEntry(KEY)
    } catch (e: Exception) {
      // There was none.
    }
    prefs(c).edit().clear().apply()
  }

  /** Guard `text` behind a fingerprint, asked for now. Says "ok", or "" when it was not given. */
  fun keep(activity: FragmentActivity, text: String, done: (String) -> Unit) {
    try {
      forget(activity)
      val cipher = Cipher.getInstance(MODE).apply { init(Cipher.ENCRYPT_MODE, newKey()) }
      ask(activity, cipher, "Fingerprint for the journal") { c ->
        if (c == null) {
          forget(activity)
          done("")
        } else {
          val sealed = c.doFinal(text.toByteArray(Charsets.UTF_8))
          prefs(activity).edit()
            .putString("iv", Base64.encodeToString(c.iv, Base64.NO_WRAP))
            .putString("text", Base64.encodeToString(sealed, Base64.NO_WRAP))
            .apply()
          done("ok")
        }
      }
    } catch (e: Exception) {
      forget(activity)
      done("")
    }
  }

  /** Give the text back after a fingerprint. "": not given (or nothing is kept); "gone": the key is no more. */
  fun open(activity: FragmentActivity, done: (String) -> Unit) {
    val iv = prefs(activity).getString("iv", null)
    val sealed = prefs(activity).getString("text", null)
    if (iv == null || sealed == null) {
      done("")
      return
    }
    try {
      val key = KeyStore.getInstance(STORE).apply { load(null) }.getKey(KEY, null) as? SecretKey
      if (key == null) {
        forget(activity)
        done("gone")
        return
      }
      val cipher = Cipher.getInstance(MODE).apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP))) }
      ask(activity, cipher, "Open the journal") { c ->
        done(if (c == null) "" else String(c.doFinal(Base64.decode(sealed, Base64.NO_WRAP)), Charsets.UTF_8))
      }
    } catch (e: KeyPermanentlyInvalidatedException) {
      forget(activity)
      done("gone")
    } catch (e: Exception) {
      done("")
    }
  }

  /** The question of Android for a fingerprint. `done` hears the cipher it released, or null. Once. */
  private fun ask(activity: FragmentActivity, cipher: Cipher, title: String, done: (Cipher?) -> Unit) {
    var told = false
    val tell = { c: Cipher? ->
      if (!told) {
        told = true
        try {
          done(c)
        } catch (e: Exception) {
          // The cipher could not be used after all.
          if (c != null) try { done(null) } catch (e2: Exception) {}
        }
      }
    }
    activity.runOnUiThread {
      try {
        val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = tell(result.cryptoObject?.cipher)
          // Cancelled, "Use the PIN", too many tries, no sensor: not given. (A finger that is not
          // known is onAuthenticationFailed: the question stays, Android counts the tries.)
          override fun onAuthenticationError(code: Int, text: CharSequence) = tell(null)
        })
        val info = BiometricPrompt.PromptInfo.Builder()
          .setTitle(title)
          .setNegativeButtonText("Use the PIN")
          .setAllowedAuthenticators(STRONG)
          .setConfirmationRequired(false)
          .build()
        prompt.authenticate(info, BiometricPrompt.CryptoObject(cipher))
      } catch (e: Exception) {
        tell(null)
      }
    }
  }
}
