# R8 rules for the release build, on top of proguard-android-optimize.txt
# (which already keeps enum values()/valueOf(), Parcelable CREATORs, native
# methods and the classes the manifest names). AndroidX, Compose and
# kotlinx.coroutines ship their own consumer rules. The app reads JSON with
# org.json by key, never by reflection, and has no Gson/Moshi/kotlinx
# serialization, so its data classes need no field rules for that.

# The app's own classes keep their names, a conservative choice for the first
# R8 release: anything that turns a name into a class or member (saved instance
# state of enums and Serializable values, a later reflective use) keeps working,
# and stack traces stay readable without the mapping. Unused code is still
# removed and the rest is still optimized and inlined.
-keepnames class com.postdelegate.app.** { *; }

# Java serialization of saved state (the composer's provider forms and their
# options are Serializable): the fields it writes and reads, and its hooks
-keepclassmembers class * implements java.io.Serializable {
    static final long serialVersionUID;
    private static final java.io.ObjectStreamField[] serialPersistentFields;
    !static !transient <fields>;
    private void writeObject(java.io.ObjectOutputStream);
    private void readObject(java.io.ObjectInputStream);
    java.lang.Object writeReplace();
    java.lang.Object readResolve();
}

# File and line numbers in crash reports (deobfuscated with the bundle's mapping file)
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
