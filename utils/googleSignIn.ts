// Google Sign-In for the Android / iOS app (not the website).
// Needs the native package @react-native-google-signin/google-signin, so it
// only works in a dev build or APK, never in Expo Go.
import { Platform } from "react-native";
import { GoogleAuthProvider, signInWithCredential, User } from "firebase/auth";
import { auth } from "../firebaseConfig";

// "Web client" OAuth id from google-services.json (client_type 3).
// Firebase checks the Google token against this id.
const WEB_CLIENT_ID = "465570382852-5dq60omn8fmmo87edv70icn3nin1lcjg.apps.googleusercontent.com";

let configured = false;
function lib(): any {
  // Loaded lazily so the website build never touches the native module.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const m = require("@react-native-google-signin/google-signin");
  if (!configured) {
    m.GoogleSignin.configure({ webClientId: WEB_CLIENT_ID });
    configured = true;
  }
  return m;
}

export const googleAvailable = Platform.OS === "android" || Platform.OS === "ios";

// Opens the Google account picker and signs the person into Firebase.
// Returns null when they close the picker.
export async function signInWithGoogle(): Promise<User | null> {
  if (!googleAvailable) throw new Error("Google sign-in works in the PlayOn app only.");
  const { GoogleSignin, statusCodes } = lib();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await GoogleSignin.signIn();
    if (res?.type === "cancelled") return null;
    const idToken = res?.data?.idToken ?? res?.idToken;
    if (!idToken) throw new Error("Google did not return a sign-in token. Please try again.");
    const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return cred.user;
  } catch (e: any) {
    if (e?.code === statusCodes?.SIGN_IN_CANCELLED) return null;
    if (e?.code === statusCodes?.IN_PROGRESS) return null;
    if (e?.code === statusCodes?.PLAY_SERVICES_NOT_AVAILABLE) {
      throw new Error("Google Play Services is not available on this phone.");
    }
    throw e;
  }
}

// Call on logout so the account picker shows again next time.
export async function signOutGoogle() {
  if (!googleAvailable) return;
  try { await lib().GoogleSignin.signOut(); } catch { /* not signed in with Google */ }
}
