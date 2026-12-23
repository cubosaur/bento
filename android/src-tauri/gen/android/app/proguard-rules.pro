# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# Bento: Tauri finds the plugin through JNI by its name (src-tauri/src/lib.rs:
# register_android_plugin) and its commands by their names.
-keep class io.github.cubosaur.bento.BentoPlugin { *; }
# The page without a window calls `bentoWidget.call` by its name (WidgetSync.kt).
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
