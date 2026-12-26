import { useAuthStore } from "@/store/useAuthStore";
import { useUserStore } from "@/store/useUserStore";
import { useCreditsStore } from "@/store/useCreditsStore";
import { useBookingStore } from "@/store/useBookingStore";
import { useGuestStore } from "@/store/useGuestStore";
import { InAppNoticeBanner } from "@/components/InAppNoticeBanner";
import { AppUpdatePrompt } from "@/components/AppUpdatePrompt";
import { TapWaitOverlay } from "@/components/TapWaitOverlay";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { useRouter, useSegments, Stack } from "expo-router";
import { isRunningInExpoGo } from "expo";
import * as SplashScreen from "expo-splash-screen";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { ensureIconFonts } from "@/lib/ensureIconFonts";
import { openSignedInEntry } from "@/lib/onboardingDraft";
import { LogBox, View } from "react-native";
import { warmUpApiConnection } from "@/lib/api";
import "../global.css";

// Automatically handles web redirect authentication flows
WebBrowser.maybeCompleteAuthSession();

// Pre-warm TCP and TLS socket to backend so first user actions execute with zero cold-start delay
warmUpApiConnection();

// Expo Go prints this the moment expo-notifications is imported, and Android
// Expo Go throws if a remote token is requested. The hook never loads that
// module in Expo Go. This keeps a stray import from covering the screen.
if (isRunningInExpoGo()) {
  LogBox.ignoreLogs([
    "expo-notifications",
    "not fully supported in Expo Go",
    "was removed from Expo Go",
  ]);
}

// Keep the native splash visible until our animated splash takes over
SplashScreen.preventAutoHideAsync();

// Icon fonts are packed into the JS bundle in dev. Start that before the first
// screen mounts, or every icon tries to download its font from Metro and the
// failure is an uncaught red screen.
const iconFontsReady = ensureIconFonts();

function AuthGate() {
  const { isLoaded, isSignedIn, isOnboarded, token } = useAuthStore();
  const { isGuest, isExpired: isGuestExpired } = useGuestStore();
  const segments = useSegments();
  const router = useRouter();
  usePushNotifications();

  useEffect(() => {
    if (isSignedIn && token) {
      useUserStore.getState().fetchProfile(token);
      useCreditsStore.getState().fetchWallet(token);
      useBookingStore.getState().fetchBookings(token);
    }
  }, [isSignedIn, token]);

  useEffect(() => {
    if (!isLoaded) return;

    const firstSegment = segments[0] as string | undefined;
    const secondSegment = (segments as string[])[1];
    const inAuthGroup = firstSegment === "(auth)";
    const inOnboarding = firstSegment === "onboarding";
    const inGuestExpired = firstSegment === "guest-expired";
    const inIntro = firstSegment === "intro";
    const inTabs = firstSegment === "(tabs)";
    const inGoogleReturn = firstSegment === "oauth";
    // segments is empty ([]) or has "index" when on the root starting animation
    const isOnRoot = (segments as string[]).length === 0 || firstSegment === "index" || !firstSegment;

    // Don't redirect away from the animated splash screen or an onboarding screen.
    // Gym detail is left alone below so a member can still press Next to choose it.
    if (isOnRoot || inOnboarding || inGoogleReturn) return;

    if (inIntro) {
      if (isSignedIn && !isGuest) {
        openSignedInEntry(router);
      }
      return;
    }

    if (isGuest && isGuestExpired) {
      if (!inGuestExpired) {
        router.replace("/guest-expired" as any);
      }
      return;
    }

    if (!isSignedIn && !isGuest && !inAuthGroup && !inGuestExpired) {
      router.replace("/(auth)/create-account" as any);
    } else if (isSignedIn && !isGuest) {
      const user = useAuthStore.getState().user;
      const hasPhone = !!(user?.phone && user.phone.trim().length >= 10);

      const hasPrimaryGym = !!user?.primaryGym;
      if (isOnboarded && hasPrimaryGym) {
        // Stay on sign-in long enough for the "You're signed in" step.
        // Continue on that screen sends them into the app.
        if (inAuthGroup && secondSegment !== "verify-number") {
          router.replace("/(tabs)");
        }
        return;
      }

      // Join collects mobile, email, name, and date of birth on create-account.
      // Leave that screen, profile details, and phone sign-in alone.
      if (inAuthGroup && (secondSegment === "create-account" || secondSegment === "profile-details" || secondSegment === "verify-number")) {
        return;
      }

      // Mobile number, real email (not synthetic @zonofit.com), and real name are strictly mandatory
      const displayName = (user as any)?.fullName || (user as any)?.name;
      const needsProfileCompletion =
        !hasPhone ||
        !user?.email ||
        user.email.endsWith("@zonofit.com") ||
        !displayName ||
        displayName === "ZONOFIT MEMBER";
      if (needsProfileCompletion) {
        router.replace("/(auth)/create-account" as any);
        return;
      }

      // Signed in, but the membership is not finished: only redirect from root or (auth)
      // so the user can freely navigate tabs, onboarding, gym, and checkout screens.
      if (!inAuthGroup && firstSegment !== undefined) return;
      openSignedInEntry(router);
    }
  }, [isLoaded, isSignedIn, isOnboarded, isGuest, isGuestExpired, segments]);

  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="oauth/google" options={{ headerShown: false }} />
        <Stack.Screen name="booking-pass" options={{ headerShown: false }} />
      </Stack>
      <InAppNoticeBanner />
      <AppUpdatePrompt />
      <TapWaitOverlay />
    </View>
  );
}

export default function RootLayout() {
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    useAuthStore.getState().initialize();
    useGuestStore.getState().initializeGuest();
    let live = true;
    iconFontsReady.finally(() => {
      if (live) setFontsReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!fontsReady) return null;
  return <AuthGate />;
}
