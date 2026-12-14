import {
  View,
  Text,
  StyleSheet,
  
  StatusBar,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
} from "react-native";
import { useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { pickPhotos, takePhoto, uploadPhoto } from "../../utils/cloudinary";
import { auth, db } from "../../firebaseConfig";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

export default function EditProfile() {
    const insets = useSafeAreaInsets(); 
  const router = useRouter();

  // ── Profile photo ─────────────────────────────────────────────────────
  // The owner used to have to paste an image link here, which in practice
  // meant nobody set a photo. Same pick-shrink-upload path the turf listing
  // form uses; the link Cloudinary gives back is what we save.
  // The chooser is a sheet of our own, not Alert.alert: Android's dialog takes
  // three buttons at most and drops the rest without a word, so a four-option
  // chooser behaved differently on every phone.
  const getPhoto = async (from: "camera" | "gallery") => {
    setPhotoSheet(false);

    let uri: string | null = null;
    try {
      uri = from === "camera" ? await takePhoto() : (await pickPhotos(1))[0] ?? null;
    } catch (e: any) {
      return Alert.alert(
        e?.message === "PERMISSION" ? "Permission needed" : "Could not open photos",
        e?.message === "PERMISSION"
          ? `PlayOn needs permission to use your ${from === "camera" ? "camera" : "photos"}. Open Settings \u2192 Apps \u2192 PlayOn \u2192 Permissions and allow it.`
          : `Could not open the ${from === "camera" ? "camera" : "gallery"}.\n\n${String(e?.message || e)}`,
      );
    }
    if (!uri) return;

    setPhotoBusy(true);
    try {
      setPhoto(await uploadPhoto(uri, "owner-profile"));
    } catch (e: any) {
      Alert.alert("Upload failed", `The photo did not reach the server.\n\n${String(e?.message || e)}`);
    } finally {
      setPhotoBusy(false);
    }
  };

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [photo, setPhoto] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      const uid = auth.currentUser?.uid;

      if (!uid) {
        setLoading(false);
        return;
      }

      const snap = await getDoc(doc(db, "users", uid));

      if (snap.exists()) {
        const data = snap.data();
        setName(data?.name || "");
        setEmail(data?.email || "");
        setPhone(data?.phone || "");
        setPhoto(data?.photo || "");
        setBusinessName(data?.businessName || "");
        setLocation(data?.location || "");
        setDescription(data?.description || "");
      }
    } catch (error) {
      console.log(error);
      Alert.alert("Error", "Unable to load profile details.");
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    const uid = auth.currentUser?.uid;

    if (!uid) {
      Alert.alert("Error", "User not found.");
      return;
    }

    if (!name.trim() || !businessName.trim() || !location.trim()) {
      Alert.alert(
        "Missing fields",
        "Please fill name, business name, and location."
      );
      return;
    }

    try {
      setSaving(true);

      // merge, not updateDoc: updateDoc throws outright when the document is
      // missing, which looks to the owner like the save quietly did nothing.
      await setDoc(doc(db, "users", uid), {
        name: name.trim(),
        phone: phone.trim(),
        photo: photo.trim(),
        businessName: businessName.trim(),
        location: location.trim(),
        description: description.trim(),
      }, { merge: true });

      Alert.alert("Success", "Profile updated successfully.");
      router.back();
    } catch (error: any) {
      console.log(error);
      Alert.alert("Could not save", `${String(error?.message || error)}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.loaderContainer}>
        <StatusBar barStyle="light-content" backgroundColor="#15803D" />
        <ActivityIndicator size="large" color="#0F766E" />
        <Text style={styles.loaderText}>Loading profile editor...</Text>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#15803D" />

      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets
        style={styles.container}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={20} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.headerTag}>ACCOUNT</Text>
            <Text style={styles.title}>Personal information</Text>
          </View>
        </View>

        <View style={styles.previewCard}>
          <TouchableOpacity onPress={() => setPhotoSheet(true)} disabled={photoBusy} activeOpacity={0.8}
            accessibilityLabel="Change profile photo">
            <Image
              source={{
                uri:
                  photo ||
                  "https://cdn-icons-png.flaticon.com/512/149/149071.png",
              }}
              style={styles.avatar}
            />
            <View style={styles.cameraBadge}>
              {photoBusy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Ionicons name="camera" size={13} color="#fff" />}
            </View>
          </TouchableOpacity>
          <View style={styles.previewTextWrap}>
            <Text style={styles.previewName} numberOfLines={1}>{name || "Owner Name"}</Text>
            <Text style={styles.previewBusiness} numberOfLines={1}>
              {businessName || "Business Name"}
            </Text>
            <Text style={styles.previewLocation} numberOfLines={1}>
              {location || "Business Location"}
            </Text>
          </View>
        </View>

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Personal Information</Text>

          <Text style={styles.label}>Full Name</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Enter your full name"
            placeholderTextColor="#7B8A97"
            style={styles.input}
          />

          <Text style={styles.label}>Email</Text>

<View style={styles.readonlyBox}>
  <Text style={styles.readonlyText}>
    {email || "No email found"}
  </Text>
</View>

          <Text style={styles.label}>Phone Number</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="Enter phone number"
            placeholderTextColor="#7B8A97"
            style={styles.input}
            keyboardType="phone-pad"
          />

          <Text style={styles.sectionTitle}>Business Information</Text>

          <Text style={styles.label}>Business Name</Text>
          <TextInput
            value={businessName}
            onChangeText={setBusinessName}
            placeholder="Enter business name"
            placeholderTextColor="#7B8A97"
            style={styles.input}
          />

          <Text style={styles.label}>Location</Text>
          <TextInput
            value={location}
            onChangeText={setLocation}
            placeholder="Enter business location"
            placeholderTextColor="#7B8A97"
            style={styles.input}
          />


          <Text style={styles.label}>Business Description</Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="Write something about your business"
            placeholderTextColor="#7B8A97"
            style={[styles.input, styles.textArea]}
            multiline
            numberOfLines={5}
            textAlignVertical="top"
          />

          <TouchableOpacity
            style={styles.primaryButton}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryButtonText}>
              {saving ? "Saving..." : "Save Changes"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => router.back()}
            disabled={saving}
            activeOpacity={0.85}
          >
            <Text style={styles.secondaryButtonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ── Photo chooser ────────────────────────────────────────────── */}
      <Modal
        visible={photoSheet}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoSheet(false)}
      >
        <TouchableOpacity style={ps.backdrop} activeOpacity={1} onPress={() => setPhotoSheet(false)}>
          <TouchableOpacity style={ps.sheet} activeOpacity={1}>
            <View style={ps.handle} />
            <Text style={ps.title}>Profile photo</Text>
            <Text style={ps.sub}>Players see this next to your turf.</Text>

            <TouchableOpacity style={ps.row} onPress={() => getPhoto("camera")} activeOpacity={0.7}>
              <View style={[ps.rowIcon, { backgroundColor: "#ECFDF5" }]}>
                <Ionicons name="camera-outline" size={19} color="#15803D" />
              </View>
              <Text style={ps.rowTxt}>Take a photo</Text>
              <Ionicons name="chevron-forward" size={17} color="#CBD5E1" />
            </TouchableOpacity>

            <TouchableOpacity style={[ps.row, ps.rowLine]} onPress={() => getPhoto("gallery")} activeOpacity={0.7}>
              <View style={[ps.rowIcon, { backgroundColor: "#EFF6FF" }]}>
                <Ionicons name="images-outline" size={19} color="#2563EB" />
              </View>
              <Text style={ps.rowTxt}>Choose from gallery</Text>
              <Ionicons name="chevron-forward" size={17} color="#CBD5E1" />
            </TouchableOpacity>

            {!!photo && (
              <TouchableOpacity
                style={[ps.row, ps.rowLine]}
                onPress={() => { setPhoto(""); setPhotoSheet(false); }}
                activeOpacity={0.7}
              >
                <View style={[ps.rowIcon, { backgroundColor: "#FEE2E2" }]}>
                  <Ionicons name="trash-outline" size={19} color="#DC2626" />
                </View>
                <Text style={[ps.rowTxt, { color: "#DC2626" }]}>Remove photo</Text>
                <View style={{ width: 17 }} />
              </TouchableOpacity>
            )}

            <TouchableOpacity style={ps.cancel} onPress={() => setPhotoSheet(false)} activeOpacity={0.8}>
              <Text style={ps.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const ps = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(11,18,32,0.45)", justifyContent: "flex-end" },
  sheet:    { backgroundColor: "#fff", borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 26 },
  handle:   { alignSelf: "center", width: 38, height: 4, borderRadius: 2, backgroundColor: "#E5E7EB", marginBottom: 14 },
  title:    { fontSize: 16, fontWeight: "900", color: "#0B1220" },
  sub:      { fontSize: 12.5, color: "#6B7280", marginTop: 3, marginBottom: 10 },
  row:      { flexDirection: "row", alignItems: "center", gap: 12, height: 58 },
  rowLine:  { borderTopWidth: 1, borderTopColor: "#F1F3F5" },
  rowIcon:  { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  rowTxt:   { flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: "700", color: "#0B1220" },
  cancel:   { height: 48, borderRadius: 13, backgroundColor: "#F3F4F6", alignItems: "center", justifyContent: "center", marginTop: 12 },
  cancelTxt:{ fontSize: 14.5, fontWeight: "800", color: "#4B5563" },
});

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#EEF4F7",
  },

  container: {
    flex: 1,
    backgroundColor: "#EEF4F7",
  },

  content: {
    paddingBottom: 28,
  },

  loaderContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#EEF4F7",
  },

  loaderText: {
    marginTop: 12,
    fontSize: 15,
    color: "#4C6576",
    fontWeight: "600",
  },

  // The same square green strip every other owner screen uses.
  header: {
    backgroundColor: "#15803D",
    paddingHorizontal: 16,
    paddingBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.14)",
    justifyContent: "center",
    alignItems: "center",
  },
  headerTag: {
    fontSize: 10.5,
    letterSpacing: 1.3,
    fontWeight: "800",
    color: "#DCFCE7",
  },
  title: {
    fontSize: 21,
    fontWeight: "900",
    color: "#fff",
  },

  previewCard: {
    marginHorizontal: 16,
    marginTop: 16,
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: "#D8E3E9",
    flexDirection: "row",
    alignItems: "center",
  },

  avatar: {
    width: 78,
    height: 78,
    borderRadius: 999,
    backgroundColor: "#D6E3EA",
  },

  cameraBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#15803D",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
  },

  previewTextWrap: {
    marginLeft: 14,
    flex: 1,
  },

  previewName: {
    fontSize: 17,
    fontWeight: "800",
    color: "#081120",
  },

  previewBusiness: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: "600",
    color: "#3A5261",
  },

  previewLocation: {
    marginTop: 4,
    fontSize: 13,
    color: "#607585",
  },

  formCard: {
    marginHorizontal: 16,
    marginTop: 18,
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: "#D8E3E9",
  },

  sectionTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#081120",
    marginBottom: 14,
    marginTop: 8,
  },

  label: {
    color: "#6A7E8B",
    fontSize: 13,
    fontWeight: "700",
    marginBottom: 8,
    marginTop: 10,
    textTransform: "uppercase",
  },

  input: {
    backgroundColor: "#F8FBFD",
    borderWidth: 1,
    borderColor: "#D8E3EA",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 15,
    color: "#081120",
  },

  textArea: {
    minHeight: 120,
  },

  primaryButton: {
    backgroundColor: "#081120",
    paddingVertical: 15,
    borderRadius: 15,
    alignItems: "center",
    marginTop: 24,
  },

  primaryButtonText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 15,
  },

  secondaryButton: {
    backgroundColor: "#E8EEF2",
    paddingVertical: 15,
    borderRadius: 15,
    alignItems: "center",
    marginTop: 12,
  },

  secondaryButtonText: {
    color: "#081120",
    fontWeight: "700",
    fontSize: 15,
  },
  readonlyBox: {
  backgroundColor: "#EEF3F6",
  borderWidth: 1,
  borderColor: "#D8E3EA",
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 14,
},

readonlyText: {
  fontSize: 15,
  color: "#607585",
  fontWeight: "600",
},
});
