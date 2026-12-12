# kotlinx.serialization: keep the generated serializers of the app's models.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class app.briefready.core.** {
    *** Companion;
}
-keepclasseswithmembers class app.briefready.core.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class app.briefready.core.**$$serializer { *; }

# OkHttp ships its own rules; these silence warnings about optional TLS providers it never loads on Android.
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
