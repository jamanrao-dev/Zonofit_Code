import React, { useRef, useEffect, useState } from "react";
import { 
  ScrollView, 
  Text, 
  View, 
  Pressable, 
  StyleSheet,
  BackHandler,
  ToastAndroid,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
  TextInput,
  Image,
  Animated,
  Easing,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/store/useAuthStore";
import { useUserStore } from "@/store/useUserStore";
import { useCreditsStore } from "@/store/useCreditsStore";
import { useGuestStore } from "@/store/useGuestStore";
import { useBookingStore } from "@/store/useBookingStore";
import { ZonoNoticeMark } from "@/components/ZonoNoticeMark";
import BookingModal from "@/components/BookingModal";
import BookingConfirmedModal from "@/components/BookingConfirmedModal";
import CancelBookingSheet from "@/components/CancelBookingSheet";
import { SwipeableTabScreen } from "@/components/SwipeableTabScreen";
import { promptGuestAccount } from "@/lib/guestAccount";
import { ackPush, ackRoute } from "@/lib/tapAck";
import { pingLocationProximity } from "@/lib/proximityCheck";
import { openSignedInEntry } from "@/lib/onboardingDraft";

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning,";
  if (hour < 17) return "Good afternoon,";
  return "Good evening,";
}

function AccordionItem({ 
  title, 
  children, 
  defaultOpen = false 
}: { 
  title: string; 
  children: React.ReactNode; 
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={homeStyles.accordionItem}>
      <Pressable onPress={() => setOpen(!open)} style={homeStyles.accordionSummary}>
        <Text style={homeStyles.accordionSummaryText}>{title}</Text>
        <Text style={homeStyles.accordionToggle}>{open ? "–" : "+"}</Text>
      </Pressable>
      {open && <View style={homeStyles.accordionBody}>{children}</View>}
    </View>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, token, isOnboarded } = useAuthStore();
  const { 
    name: storeName,
    email: storeEmail,
    phone: storePhone,
    dob: storeDob,
    address: storeAddress,
    avatarUrl: storeAvatarUrl,
    visitsRemaining, 
    membershipStatus,
    gymApprovalStatus,
    gymApprovedAt,
    perVisitRupees,
    primaryGymName: userPrimaryGymName,
    primaryGymId: userPrimaryGymId,
    primaryGymCreditCost,
    totalWorkouts, 
    currentMonth, 
    identityStage, 
    uploadAvatar,
    updateVerificationDetails,
  } = useUserStore();
  const { credits, membershipInfo } = useCreditsStore();
  const { isGuest, checkExpiry, endGuestSession, selectedGymName, selectedGymId, getHoursRemaining } = useGuestStore();
  const { bookingStatus, bookedGymName, bookedTime, bookedCost, isCancelling } = useBookingStore();

  const [opening, setOpening] = useState<null | "pass" | "journey" | "wallet" | "invite" | "gym">(null);
  const openingLock = useRef<string | null>(null);
  const [cancelPrompt, setCancelPrompt] = useState<{
    isMandatory: boolean;
    refundAmount: number;
  } | null>(null);
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [showConfirmedModal, setShowConfirmedModal] = useState(false);
  const [showReviewTimingSheet, setShowReviewTimingSheet] = useState(false);
  const [showProfileStatusSheet, setShowProfileStatusSheet] = useState(false);
  const [showEditDetailsModal, setShowEditDetailsModal] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", phone: "", dob: "", address: "" });
  const [editError, setEditError] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const [confirmedBookingData, setConfirmedBookingData] = useState<{
    timeSlot: string;
    dateIso?: string;
    isMandatoryVisit: boolean;
    mandatoryVisitsLeft: number;
    creditsDeducted: number;
    remainingCredits: number;
  } | null>(null);

  const hasActiveMem = !isGuest && membershipStatus === "ACTIVE";
  const resolvedApprovalStatus = !isGuest ? (membershipInfo?.gymApprovalStatus || gymApprovalStatus || null) : null;
  const isGymPending = hasActiveMem && resolvedApprovalStatus === "PENDING";
  const resolvedApprovedAt = membershipInfo?.gymApprovedAt || gymApprovedAt;
  const approvedAtMs = resolvedApprovedAt ? new Date(resolvedApprovedAt).getTime() : 0;
  const hasBookedFirstVisit = totalWorkouts > 0 || bookingStatus !== "Not Booked";
  const isNewlyApproved =
    hasActiveMem &&
    !hasBookedFirstVisit &&
    resolvedApprovalStatus === "APPROVED" &&
    approvedAtMs > 0 &&
    Date.now() - approvedAtMs < 72 * 60 * 60 * 1000;

  const displayName = storeName && storeName !== "Member" ? storeName : (user?.username || "Member");
  const displayEmail = storeEmail || user?.email || "";
  const displayPhone = storePhone || user?.phone || "";
  const displayDob = storeDob || "";
  const displayAddress = storeAddress || "";

  const triggerToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 2200);
  };

  useEffect(() => {
    if (!isGymPending && !isNewlyApproved) return;
    pulseAnim.setValue(0);
    const loop = Animated.loop(
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: 2400,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [isGymPending, isNewlyApproved, pulseAnim]);

  const resolvedGymName = (
    membershipInfo?.gymName && 
    membershipInfo.gymName !== "None" && 
    membershipInfo.gymName !== "Select a Gym" && 
    membershipInfo.gymName !== "Primary Gym" &&
    membershipInfo.gymName !== "ZonoFit Partner Gym" &&
    membershipInfo.gymName !== "FitZone Pro"
  ) ? membershipInfo.gymName 
    : (userPrimaryGymName || selectedGymName || user?.primaryGym || "Your Primary Gym");

  const hasActiveMembership = Boolean(membershipInfo && membershipInfo.status === "ACTIVE");
  const planType = (membershipInfo as any)?.planType;
  const isTrialPass = planType === "DAY_PASS" || planType === "WEEKLY_PASS";
  const cycleNum = hasActiveMembership && !isTrialPass ? (membershipInfo?.cycleNumber || currentMonth || 0) : 0;
  const mandatoryVisits = hasActiveMembership ? (membershipInfo?.mandatoryVisits || 10) : 0;
  const visitsLeft = typeof visitsRemaining === "number" && visitsRemaining <= mandatoryVisits
    ? Math.max(0, visitsRemaining)
    : (typeof membershipInfo?.mandatoryVisitsRemaining === "number"
        ? Math.min(mandatoryVisits, Math.max(0, membershipInfo.mandatoryVisitsRemaining))
        : Math.max(0, mandatoryVisits - (bookingStatus === "Booked" && (bookedCost === 0 || bookedCost === undefined) ? 1 : 0)));

  const completedVisits = Math.max(0, mandatoryVisits - visitsLeft);

  const effectiveCredits = credits;
  const guestHours = getHoursRemaining();

  useEffect(() => {
    if (token) {
      useCreditsStore.getState().fetchWallet(token);
      useUserStore.getState().fetchProfile(token);
      useBookingStore.getState().fetchBookings(token);
    }
  }, [token]);

  const scrollRef = useRef<ScrollView>(null);
  const lastBackPressTime = useRef<number>(0);

  useFocusEffect(
    React.useCallback(() => {
      openingLock.current = null;
      setOpening(null);
      if (token) {
        useUserStore.getState().fetchProfile(token);
        useCreditsStore.getState().fetchWallet(token);
      }
      const onBackPress = () => {
        const now = Date.now();
        if (now - lastBackPressTime.current < 2000) {
          BackHandler.exitApp();
          return true;
        }

        lastBackPressTime.current = now;
        if (Platform.OS === "android") {
          ToastAndroid.show("Press back again to exit", ToastAndroid.SHORT);
        }
        return true;
      };

      const subscription = BackHandler.addEventListener("hardwareBackPress", onBackPress);
      return () => subscription.remove();
    }, [])
  );

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    pingLocationProximity().catch(() => {});
  }, []);

  const askCancelToday = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const currentCost = useBookingStore.getState().bookedCost;
    const isMandatory = currentCost === 0 || currentCost === undefined;
    const currentCredits = useCreditsStore.getState().credits;

    if (isMandatory && currentCredits < 2) {
      Alert.alert(
        "Cannot Cancel Booking",
        `Cancelling a mandatory visit requires a flat 2 Credits fee, but your wallet balance is only ${currentCredits} Credits.\n\nPlease buy credits to cancel this booking.`,
        [
          { text: "OK", style: "cancel" },
          { text: "Buy Credits", onPress: () => ackPush(router, "/(tabs)/credits") }
        ]
      );
      return;
    }

    setCancelPrompt({
      isMandatory,
      refundAmount: Math.max(0, (currentCost || 8) - 2),
    });
  };

  const confirmCancelToday = async () => {
    const result = await useBookingStore.getState().cancelBooking();
    if (!result?.success) {
      throw new Error(result?.message || "Could not cancel booking.");
    }
  };

  const handleOpenPrimaryBooking = () => {
    if (isGuest) {
      promptGuestAccount(router, endGuestSession, "Activate your membership to book visits at partner gyms.");
      return;
    }

    if (isGymPending) {
      setShowReviewTimingSheet(true);
      return;
    }

    if (!isOnboarded && !userPrimaryGymId) {
      openGymPick();
      return;
    }

    if (bookingStatus !== "Not Booked") {
      Alert.alert(
        "Active Booking Exists",
        "You already have an active gym booking today. Please complete or cancel it before booking another."
      );
      return;
    }

    const extraVisitCredits = typeof primaryGymCreditCost === "number" && primaryGymCreditCost > 0
      ? primaryGymCreditCost
      : 8;
    if (visitsLeft === 0 && credits < extraVisitCredits) {
      Alert.alert(
        "Insufficient Credits",
        `This booking requires ${extraVisitCredits} credits, but you currently have ${credits} credits. Please buy credits to continue.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Buy Credits", onPress: () => ackPush(router, "/(tabs)/credits") }
        ]
      );
      return;
    }

    if (!userPrimaryGymId) {
      if (!useAuthStore.getState().isOnboarded) {
        openGymPick();
        return;
      }
      if (token) void useUserStore.getState().fetchProfile(token);
      Alert.alert(
        "Primary Gym Unavailable",
        "We could not load your primary gym yet. Pull down to refresh your profile or explore partner gyms."
      );
      return;
    }

    setShowBookingModal(true);
  };

  const handleConfirmPrimaryBooking = async (slotTime: string, dateIso?: string) => {
    if (!userPrimaryGymId) {
      Alert.alert("Booking Error", "Primary gym is not configured on your membership yet.");
      return;
    }
    const isMandatory = visitsLeft > 0;
    const extraVisitCredits = typeof primaryGymCreditCost === "number" && primaryGymCreditCost > 0
      ? primaryGymCreditCost
      : 8;
    const effectiveCost = isMandatory ? 0 : extraVisitCredits;
    const gymId = userPrimaryGymId;
    const dateToUse = dateIso || new Date().toISOString();

    const success = await useBookingStore.getState().bookVisit(
      gymId,
      resolvedGymName,
      dateToUse,
      slotTime,
      effectiveCost
    );

    if (success) {
      const remainingCredits = useCreditsStore.getState().credits;
      const updatedVisitsRemaining = useUserStore.getState().visitsRemaining;
      const charged = useBookingStore.getState().bookedCost;
      setConfirmedBookingData({
        timeSlot: slotTime,
        dateIso: dateToUse,
        isMandatoryVisit: charged === 0,
        mandatoryVisitsLeft: updatedVisitsRemaining,
        creditsDeducted: charged,
        remainingCredits,
      });
      setShowBookingModal(false);
      setTimeout(() => {
        setShowConfirmedModal(true);
      }, 150);
    } else {
      const reason = useBookingStore.getState().lastBookingError;
      Alert.alert("Booking Error", reason || "Unable to confirm booking. Please check your credit balance or connection.");
    }
  };

  useEffect(() => {
    if (isGuest && checkExpiry()) {
      router.replace("/guest-expired" as any);
    }
  }, [isGuest]);

  const clearOpening = () => {
    openingLock.current = null;
    setOpening(null);
  };

  const openScreen = (key: "pass" | "journey" | "wallet" | "invite", path: string) => {
    if (openingLock.current) return;
    const started = ackRoute("Opening…", () => router.push(path as any), clearOpening);
    if (!started) return;
    openingLock.current = key;
    setOpening(key);
  };

  const openGymPick = () => {
    if (openingLock.current) return;
    const started = ackRoute("Opening…", () => {
      if (isGuest && selectedGymId) {
        router.push({
          pathname: `/gym/${selectedGymId}`,
          params: { name: selectedGymName || "" },
        } as any);
        return;
      }
      if (isGuest) {
        router.push("/partner-gyms?city=Udaipur" as any);
        return;
      }
      if (userPrimaryGymId) {
        router.push({
          pathname: `/gym/${userPrimaryGymId}`,
          params: { name: resolvedGymName },
        } as any);
        return;
      }
      router.push("/partner-gyms" as any);
    }, clearOpening);
    if (!started) return;
    openingLock.current = "gym";
    setOpening("gym");
  };

  const handleOpenEditDetails = () => {
    setEditForm({
      name: displayName === "Member" ? "" : displayName,
      phone: displayPhone,
      dob: displayDob,
      address: displayAddress,
    });
    setEditError(null);
    setShowEditDetailsModal(true);
  };

  const handleSaveDetails = async () => {
    const trimmedName = editForm.name.trim();
    const digitsPhone = editForm.phone.replace(/\D/g, "");
    if (trimmedName.length < 2) {
      setEditError("Enter your full name (at least 2 characters).");
      return;
    }
    if (editForm.phone.trim() && digitsPhone.length < 10) {
      setEditError("Enter a valid 10-digit mobile number.");
      return;
    }
    setSavingDetails(true);
    setEditError(null);
    const result = await updateVerificationDetails({
      name: trimmedName,
      ...(editForm.phone.trim() ? { phone: editForm.phone.trim() } : {}),
      ...(editForm.dob.trim() ? { dob: editForm.dob.trim() } : {}),
      address: editForm.address.trim(),
    });
    setSavingDetails(false);
    if (!result.success) {
      setEditError(result.message || "Could not update details.");
      return;
    }
    setShowEditDetailsModal(false);
    triggerToast("Details updated");
    if (token) {
      void useUserStore.getState().fetchProfile(token, { force: true });
    }
  };

  const handlePickPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission Needed", "Allow photo library access to upload a clear profile photo.");
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.75,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      setUploadingPhoto(true);
      const res = await uploadAvatar(picked.assets[0].uri);
      setUploadingPhoto(false);
      if (res.success) {
        triggerToast("Photo added");
      } else {
        Alert.alert("Upload Failed", res.message || "Could not upload photo.");
      }
    } catch (err: any) {
      setUploadingPhoto(false);
      Alert.alert("Photo Error", err?.message || "Could not pick image.");
    }
  };

  return (
    <SwipeableTabScreen currentTab="index">
      <SafeAreaView style={homeStyles.container} edges={["top"]}>
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[homeStyles.scrollContent, { paddingBottom: 160 + insets.bottom }]}
        >
          {/* HEADER */}
          <View style={homeStyles.hd}>
            <View>
              <Text style={homeStyles.hdSmall}>{getGreeting()}</Text>
              <Text style={homeStyles.hdTitle}>
                Hi, {isGuest ? "Guest" : (user?.username?.split(" ")[0] || "Member")}
              </Text>
            </View>
            <View style={homeStyles.hdRow}>
              {isGuest && (
                <View style={homeStyles.pill}>
                  <Ionicons name="time-outline" size={14} color="#8A5A00" />
                  <Text style={homeStyles.pillText}>{guestHours}h left</Text>
                </View>
              )}
              <Pressable
                onPress={() => ackPush(router, "/(tabs)/profile")}
                style={homeStyles.ibAv}
                accessibilityLabel="Profile"
              >
                <Text style={homeStyles.ibAvText}>
                  {isGuest ? "G" : (user?.username?.[0]?.toUpperCase() || "M")}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* APPROVAL STATUS BANNER */}
          {(isGymPending || isNewlyApproved) && (
            <Pressable
              style={[homeStyles.reviewBanner, isNewlyApproved && homeStyles.reviewBannerOk]}
              onPress={() => setShowProfileStatusSheet(true)}
            >
              <View style={[homeStyles.reviewDotWrap, isNewlyApproved && { borderColor: "#1F7A3F" }]}>
                <Animated.View
                  pointerEvents="none"
                  style={[
                    homeStyles.reviewDotPulse,
                    { borderColor: isNewlyApproved ? "#1F7A3F" : "#B7791F" },
                    {
                      opacity: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] }),
                      transform: [{ scale: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.5] }) }],
                    },
                  ]}
                />
                <Ionicons
                  name={isNewlyApproved ? "checkmark" : "time-outline"}
                  size={18}
                  color={isNewlyApproved ? "#1F7A3F" : "#B7791F"}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={homeStyles.reviewBannerTitle}>
                  {isNewlyApproved
                    ? "You're approved. Let's train!"
                    : "Almost there. Your gym is confirming your details."}
                </Text>
                <Text style={homeStyles.reviewBannerSub}>
                  {isNewlyApproved
                    ? "Your gym confirmed your profile. Booking is open."
                    : "You can explore the app. Booking opens once approved, usually ~2 hrs, max 24."}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#76867B" />
            </Pressable>
          )}

          {/* HERO CARD */}
          <View style={homeStyles.hero}>
            <View style={homeStyles.heroDecoCircle} pointerEvents="none" />

            <View style={homeStyles.heroEyeRow}>
              <Text style={homeStyles.eye}>
                Primary gym{" "}
                <Text style={homeStyles.sam}>
                  {isGuest ? "SAMPLE" : (isGymPending ? "PENDING" : (membershipStatus || "ACTIVE"))}
                </Text>
              </Text>
            </View>

            <Pressable
              onPress={openGymPick}
              disabled={opening === "gym"}
              style={homeStyles.heroGymRow}
            >
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center" }}>
                <Text style={homeStyles.heroH2} numberOfLines={1}>
                  {opening === "gym"
                    ? "Opening..."
                    : isGuest
                      ? (selectedGymName || "Choose your gym")
                      : resolvedGymName}
                </Text>
                <Text style={{ fontSize: 22, color: "#FFFFFF", marginLeft: 6 }}>›</Text>
              </View>
              <View style={homeStyles.heroLogo}>
                <ZonoNoticeMark size={28} />
              </View>
            </Pressable>

            <View style={homeStyles.heroStats}>
              <View>
                <Text style={homeStyles.heroStatSmall}>Completed Visits</Text>
                <Text style={homeStyles.heroBig}>
                  {completedVisits} <Text style={homeStyles.heroBigSpan}>/ {mandatoryVisits}</Text>
                </Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={homeStyles.heroStatSmall}>Visits Left</Text>
                <Text style={homeStyles.heroBig}>{visitsLeft}</Text>
              </View>
            </View>

            {/* Dash Line (10 dashes) */}
            <View style={homeStyles.dash}>
              {Array.from({ length: 10 }).map((_, i) => {
                const isFilled = i < (completedVisits % 10 === 0 && completedVisits > 0 ? 10 : completedVisits % 10);
                return (
                  <View 
                    key={i} 
                    style={[homeStyles.dashItem, isFilled && homeStyles.dashItemFilled]} 
                  />
                );
              })}
            </View>

            {/* Credits row */}
            <View style={homeStyles.cr}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={homeStyles.coin}>
                  <Text style={homeStyles.coinText}>₹</Text>
                </View>
                <Text style={homeStyles.crText}>Available Credits: {effectiveCredits}</Text>
              </View>
              <Pressable onPress={() => openScreen("wallet", "/(tabs)/credits")} disabled={opening === "wallet"}>
                <Text style={homeStyles.crLink}>{opening === "wallet" ? "Opening..." : "View Wallet"}</Text>
              </Pressable>
            </View>

            {membershipInfo?.pendingRenewal ? (
              <View style={{ marginBottom: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: "rgba(255,255,255,0.14)" }}>
                <Text style={{ fontSize: 12, color: "#ECFDF5", fontWeight: "600" }}>
                  Next {membershipInfo.pendingRenewal.mandatoryVisits} visits scheduled for{" "}
                  {new Date(membershipInfo.pendingRenewal.startDate).toLocaleDateString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    day: "numeric",
                    month: "short",
                  })}
                </Text>
              </View>
            ) : null}

            {/* Primary Hero Action Button */}
            <Pressable
              style={[homeStyles.wbtn, isGymPending && homeStyles.wbtnWait]}
              disabled={opening === "gym" || (!isGuest && !isGymPending && bookingStatus === "Booked" && opening === "pass")}
              onPress={
                !isGuest && !isOnboarded
                  ? openGymPick
                  : isGuest 
                  ? openGymPick 
                  : isGymPending
                    ? () => setShowReviewTimingSheet(true)
                    : (bookingStatus === "Booked" 
                        ? () => openScreen("pass", "/booking-pass") 
                        : handleOpenPrimaryBooking)
              }
            >
              {isGymPending ? (
                <View style={homeStyles.wbtnWaitInner}>
                  <Ionicons name="time-outline" size={17} color="#FFFFFF" />
                  <Text style={homeStyles.wbtnWaitText}>Booking opens after approval</Text>
                </View>
              ) : (
                <Text style={homeStyles.wbtnText}>
                  {!isGuest && !isOnboarded
                    ? "Choose your primary gym"
                    : isGuest
                    ? (opening === "gym"
                        ? "Opening..."
                        : selectedGymName
                          ? `Continue with ${selectedGymName}`
                          : "Choose your primary gym")
                    : (bookingStatus === "Booked"
                        ? (opening === "pass" ? "Opening..." : "View Today's Pass")
                        : "Book Today's Visit")}
                </Text>
              )}
            </Pressable>
          </View>

          {/* CARD 1: TODAY */}
          <View style={homeStyles.card}>
            <Text style={homeStyles.lab}>Today</Text>
            {isGymPending ? (
              <View style={homeStyles.todayRow}>
                <View style={[homeStyles.todayIconWrap, { backgroundColor: "#FFF4DF" }]}>
                  <Ionicons name="time-outline" size={22} color="#B7791F" />
                </View>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={homeStyles.todayTitle}>Waiting for your gym</Text>
                  <Text style={homeStyles.todaySub}>We’ll notify you when approved</Text>
                </View>
                <Pressable
                  style={[homeStyles.btn, homeStyles.btnWaitTint]}
                  onPress={() => setShowProfileStatusSheet(true)}
                >
                  <Text style={[homeStyles.btnText, { color: "#1F7A3F" }]}>View status</Text>
                </Pressable>
              </View>
            ) : bookingStatus === "Not Booked" ? (
              <View style={homeStyles.todayRow}>
                <View style={homeStyles.todayIconWrap}>
                  <Ionicons name="calendar-outline" size={22} color="#0F2417" />
                </View>
                <Text style={homeStyles.todayTitle}>No workout booked</Text>
                <Pressable
                  style={homeStyles.btn}
                  onPress={
                    isGuest
                      ? () => promptGuestAccount(router, endGuestSession, "Activate your membership to book visits.")
                      : handleOpenPrimaryBooking
                  }
                >
                  <Text style={homeStyles.btnText}>Book Visit</Text>
                </Pressable>
              </View>
            ) : bookingStatus === "Booked" ? (
              <View style={homeStyles.todayRow}>
                <View style={[homeStyles.todayIconWrap, { backgroundColor: "#E8F4EA" }]}>
                  <Ionicons name="checkmark-circle" size={22} color="#1F7A3F" />
                </View>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={homeStyles.todayTitle}>Workout Booked</Text>
                  <Text style={homeStyles.todaySub} numberOfLines={1}>
                    {bookedGymName || resolvedGymName} • {bookedTime || "Today"}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Pressable
                    style={({ pressed }) => [
                      homeStyles.btn,
                      { backgroundColor: "#FDE9E7", paddingHorizontal: 16 },
                      (pressed || isCancelling) && { opacity: 0.7 }
                    ]}
                    disabled={isCancelling || cancelPrompt !== null}
                    onPress={askCancelToday}
                  >
                    {isCancelling ? (
                      <ActivityIndicator size="small" color="#B3261E" />
                    ) : (
                      <Text style={[homeStyles.btnText, { color: "#B3261E" }]}>Cancel</Text>
                    )}
                  </Pressable>
                  <Pressable
                    style={homeStyles.btn}
                    disabled={opening === "pass"}
                    onPress={() => openScreen("pass", "/booking-pass")}
                  >
                    <Text style={homeStyles.btnText}>{opening === "pass" ? "Opening..." : "View Pass"}</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={homeStyles.todayRow}>
                <View style={[homeStyles.todayIconWrap, { backgroundColor: "#E8F4EA" }]}>
                  <Ionicons name="checkmark-circle" size={22} color="#1F7A3F" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={homeStyles.todayTitle}>Checked In Successfully</Text>
                  <Text style={homeStyles.todaySub}>Great work today! Keep it up.</Text>
                </View>
              </View>
            )}
          </View>

          {/* CARD 2: YOUR JOURNEY */}
          <View style={homeStyles.card}>
            <View style={homeStyles.cardHeaderRow}>
              <Text style={homeStyles.cardH3}>Your Journey</Text>
              <Pressable onPress={() => openScreen("journey", "/journey")} disabled={opening === "journey"}>
                <Text style={homeStyles.lnkText}>{opening === "journey" ? "Opening..." : "View ›"}</Text>
              </Pressable>
            </View>

            <View style={[homeStyles.cardHeaderRow, { marginTop: 12, alignItems: "flex-end" }]}>
              <View>
                <Text style={homeStyles.journeyLab}>12-Month Journey Progress</Text>
                <Text style={homeStyles.journeyMonth}>
                  Month {cycleNum}{" "}
                  <Text style={homeStyles.journeyMonthSub}>/ 12</Text>
                </Text>
              </View>
              <View style={homeStyles.tag}>
                <Text style={homeStyles.tagText}>{identityStage || "Beginner"}</Text>
              </View>
            </View>

            {/* 12 Segments */}
            <View style={homeStyles.seg}>
              {Array.from({ length: 12 }).map((_, i) => {
                const active = i < cycleNum;
                return (
                  <View 
                    key={i} 
                    style={[homeStyles.segItem, active && homeStyles.segItemOn]} 
                  />
                );
              })}
            </View>

            <View style={homeStyles.two}>
              <View>
                <Text style={homeStyles.twoLab}>Completed Visits</Text>
                <Text style={homeStyles.twoVal}>{completedVisits}</Text>
              </View>
              <View>
                <Text style={homeStyles.twoLab}>Value Protected</Text>
                <Text style={homeStyles.twoVal}>
                  ₹{Math.round(completedVisits * (perVisitRupees || 0)).toLocaleString()}
                </Text>
              </View>
            </View>
          </View>

          {/* CARD 3: REFER & EARN */}
          <View style={[homeStyles.card, homeStyles.refCard]}>
            <View style={homeStyles.cardHeaderRow}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={homeStyles.refH3}>Refer &amp; Earn</Text>
                <Text style={homeStyles.refSub}>Invite a friend, you both earn credits.</Text>
              </View>
              <Pressable
                style={homeStyles.btn}
                disabled={opening === "invite"}
                onPress={() => openScreen("invite", "/invite")}
              >
                <Text style={homeStyles.btnText}>{opening === "invite" ? "Opening..." : "Invite now"}</Text>
              </Pressable>
            </View>
          </View>

          {isGuest ? (
            <>
              {/* CARD 4: HOW ZONOFIT WORKS (GUEST ONLY) */}
              <View style={homeStyles.card}>
                <Text style={homeStyles.cardH3}>How Zonofit works</Text>
                <View style={homeStyles.step}>
                  <View style={homeStyles.stepNum}><Text style={homeStyles.stepNumText}>1</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={homeStyles.stepTitle}>Choose your primary gym</Text>
                    <Text style={homeStyles.stepDesc}>Home gym from 100+ verified partners.</Text>
                  </View>
                </View>

                <View style={homeStyles.step}>
                  <View style={homeStyles.stepNum}><Text style={homeStyles.stepNumText}>2</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={homeStyles.stepTitle}>30-day flexible cycle</Text>
                    <Text style={homeStyles.stepDesc}>Set visits at home gym, plus flexible credits.</Text>
                  </View>
                </View>

                <View style={homeStyles.step}>
                  <View style={homeStyles.stepNum}><Text style={homeStyles.stepNumText}>3</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={homeStyles.stepTitle}>Work out across the network</Text>
                    <Text style={homeStyles.stepDesc}>Use credits at any partner gym, anytime.</Text>
                  </View>
                </View>
              </View>

              {/* CARD 5: QUESTIONS (FAQ ACCORDION - GUEST ONLY) */}
              <View style={homeStyles.card}>
                <Text style={[homeStyles.cardH3, { marginBottom: 6 }]}>Questions</Text>
                
                <AccordionItem title="Can I explore without paying?" defaultOpen={true}>
                  <Text style={homeStyles.accordionBodyText}>
                    Yes. For 48 hours you can look at every partner gym, facility and plan price. No payment.
                  </Text>
                </AccordionItem>

                <AccordionItem title="Can I try multiple gyms?">
                  <Text style={homeStyles.accordionBodyText}>
                    Yes. You commit visits to your primary gym, and credits unlock any partner gym.
                  </Text>
                </AccordionItem>

                <AccordionItem title="What happens to unused credits?">
                  <Text style={homeStyles.accordionBodyText}>
                    They convert into an INR wallet at the end of the cycle, valid for 15 days.
                  </Text>
                </AccordionItem>
              </View>
            </>
          ) : (
            /* UPCOMING FEATURES BENTO GRID (SIGNED-IN ONLY) */
            <View style={homeStyles.upcomingSection}>
              <View style={homeStyles.upcomingHeader}>
                <Ionicons name="sparkles" size={18} color="#1F7A3F" />
                <Text style={homeStyles.upcomingTitle}>More Coming Your Way</Text>
              </View>

              <View style={homeStyles.bentoGrid}>
                {/* 1: Personal Training */}
                <Pressable
                  style={({ pressed }) => [homeStyles.bentoCard, pressed && homeStyles.bentoCardPressed]}
                  onPress={() => ackPush(router, "/tools/trainer-program")}
                >
                  <View style={homeStyles.bentoTop}>
                    <View style={[homeStyles.bentoIconBox, { backgroundColor: "#E8F4EA" }]}>
                      <Ionicons name="fitness-outline" size={22} color="#1F7A3F" />
                    </View>
                    <View style={homeStyles.lockPill}>
                      <Ionicons name="lock-closed" size={10} color="#FFFFFF" />
                      <Text style={homeStyles.lockPillText}>Coming Soon</Text>
                    </View>
                  </View>
                  <Text style={homeStyles.bentoCardTitle}>Personal Training</Text>
                  <Text style={homeStyles.bentoCardSub}>Dedicated fitness coaches</Text>
                </Pressable>

                {/* 2: Workout Buddy */}
                <Pressable
                  style={({ pressed }) => [homeStyles.bentoCard, pressed && homeStyles.bentoCardPressed]}
                  onPress={() => ackPush(router, "/tools/buddy-program")}
                >
                  <View style={homeStyles.bentoTop}>
                    <View style={[homeStyles.bentoIconBox, { backgroundColor: "#EBF3FE" }]}>
                      <Ionicons name="people-outline" size={22} color="#2563EB" />
                    </View>
                    <View style={homeStyles.lockPill}>
                      <Ionicons name="lock-closed" size={10} color="#FFFFFF" />
                      <Text style={homeStyles.lockPillText}>Coming Soon</Text>
                    </View>
                  </View>
                  <Text style={homeStyles.bentoCardTitle}>Workout Buddy</Text>
                  <Text style={homeStyles.bentoCardSub}>Find a workout partner</Text>
                </Pressable>

                {/* 3: Nutrition */}
                <Pressable
                  style={({ pressed }) => [homeStyles.bentoCard, pressed && homeStyles.bentoCardPressed]}
                  onPress={() => ackPush(router, "/tools/meal-scan")}
                >
                  <View style={homeStyles.bentoTop}>
                    <View style={[homeStyles.bentoIconBox, { backgroundColor: "#FFF1E7" }]}>
                      <Ionicons name="nutrition-outline" size={22} color="#D97706" />
                    </View>
                    <View style={homeStyles.lockPill}>
                      <Ionicons name="lock-closed" size={10} color="#FFFFFF" />
                      <Text style={homeStyles.lockPillText}>Coming Soon</Text>
                    </View>
                  </View>
                  <Text style={homeStyles.bentoCardTitle}>Nutrition</Text>
                  <Text style={homeStyles.bentoCardSub}>Track meals & macros</Text>
                </Pressable>

                {/* 4: AI Coaching */}
                <Pressable
                  style={({ pressed }) => [homeStyles.bentoCard, pressed && homeStyles.bentoCardPressed]}
                  onPress={() => ackPush(router, "/tools/ai-trainer")}
                >
                  <View style={homeStyles.bentoTop}>
                    <View style={[homeStyles.bentoIconBox, { backgroundColor: "#F3EEFE" }]}>
                      <Ionicons name="hardware-chip-outline" size={22} color="#7C3AED" />
                    </View>
                    <View style={homeStyles.lockPill}>
                      <Ionicons name="lock-closed" size={10} color="#FFFFFF" />
                      <Text style={homeStyles.lockPillText}>Coming Soon</Text>
                    </View>
                  </View>
                  <Text style={homeStyles.bentoCardTitle}>AI Coaching</Text>
                  <Text style={homeStyles.bentoCardSub}>Smart fitness guidance</Text>
                </Pressable>
              </View>
            </View>
          )}
        </ScrollView>

        {/* STICKY GUEST ACTIVATION BAR */}
        {isGuest && (
          <View style={[homeStyles.floatingBar, { bottom: Math.max(insets.bottom, 12) + 68 }]}>
            <Text style={homeStyles.floatingBarText} numberOfLines={2}>
              Like what you see? Activate to book visits and unlock credits.
            </Text>
            <Pressable
              style={homeStyles.floatingBarBtn}
              onPress={() => promptGuestAccount(router, endGuestSession, "Activate your membership to unlock visits and credits.")}
            >
              <Text style={homeStyles.floatingBarBtnText}>Activate</Text>
            </Pressable>
          </View>
        )}

        {/* MODALS */}
        <BookingModal
          visible={showBookingModal}
          onClose={() => setShowBookingModal(false)}
          onConfirm={handleConfirmPrimaryBooking}
          gym={{
            id: userPrimaryGymId || "",
            name: resolvedGymName,
            address: "Primary Gym (Home Base)",
            cost: typeof primaryGymCreditCost === "number" && primaryGymCreditCost > 0 ? primaryGymCreditCost : 8,
          }}
          isPrimaryGym={true}
          visitsRemaining={visitsLeft}
          mandatoryVisitsTotal={mandatoryVisits}
          availableCredits={credits}
        />

        {confirmedBookingData && (
          <BookingConfirmedModal
            visible={showConfirmedModal}
            gymName={resolvedGymName}
            gymAddress="Primary Gym (Home Base)"
            timeSlot={confirmedBookingData.timeSlot}
            dateStr={confirmedBookingData.dateIso}
            isMandatoryVisit={confirmedBookingData.isMandatoryVisit}
            mandatoryVisitsLeft={confirmedBookingData.mandatoryVisitsLeft}
            totalMandatoryVisits={mandatoryVisits}
            creditsDeducted={confirmedBookingData.creditsDeducted}
            remainingCredits={confirmedBookingData.remainingCredits}
            onViewPass={() => {
              setShowConfirmedModal(false);
              setConfirmedBookingData(null);
              router.push("/booking-pass" as any);
            }}
            onDone={() => {
              setShowConfirmedModal(false);
              setConfirmedBookingData(null);
            }}
          />
        )}

        <CancelBookingSheet
          visible={cancelPrompt !== null}
          isMandatory={cancelPrompt?.isMandatory ?? false}
          refundCredits={cancelPrompt?.refundAmount ?? 0}
          onKeep={() => setCancelPrompt(null)}
          onConfirm={confirmCancelToday}
          onDone={() => setCancelPrompt(null)}
        />

        {/* SHEET 1: ALMOST READY TO TRAIN */}
        <Modal
          visible={showReviewTimingSheet}
          transparent
          animationType="slide"
          onRequestClose={() => setShowReviewTimingSheet(false)}
        >
          <Pressable style={homeStyles.sheetBackdrop} onPress={() => setShowReviewTimingSheet(false)}>
            <Pressable style={homeStyles.sheetContainer} onPress={() => {}}>
              <View style={homeStyles.sheetHandle} />
              <View style={homeStyles.sheetClockBadge}>
                <Ionicons name="time-outline" size={28} color="#B7791F" />
              </View>
              <Text style={homeStyles.sheetTitle}>Almost ready to train</Text>
              <Text style={homeStyles.sheetSub}>
                Your gym is confirming your details. Booking opens the moment you’re approved.
              </Text>
              <View style={homeStyles.etaGrid}>
                <View style={homeStyles.etaCard}>
                  <Text style={homeStyles.etaLabel}>Usually</Text>
                  <Text style={homeStyles.etaVal}>~2 hours</Text>
                </View>
                <View style={homeStyles.etaCard}>
                  <Text style={homeStyles.etaLabel}>At most</Text>
                  <Text style={homeStyles.etaVal}>24 hours</Text>
                </View>
              </View>
              <View style={homeStyles.noticeTint}>
                <Ionicons name="notifications-outline" size={18} color="#1F7A3F" />
                <Text style={homeStyles.noticeTintText}>
                  We’ll notify you as soon as you’re approved.
                </Text>
              </View>
              <Pressable
                style={homeStyles.sheetPrimaryBtn}
                onPress={() => setShowReviewTimingSheet(false)}
              >
                <Text style={homeStyles.sheetPrimaryBtnText}>Got it, I’ll explore</Text>
              </Pressable>
              <Pressable
                style={homeStyles.sheetSecondaryBtn}
                onPress={() => {
                  setShowReviewTimingSheet(false);
                  setTimeout(() => setShowProfileStatusSheet(true), 220);
                }}
              >
                <Text style={homeStyles.sheetSecondaryBtnText}>Check my details</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        {/* SHEET 2: PROFILE STATUS / DETAILS */}
        <Modal
          visible={showProfileStatusSheet}
          transparent
          animationType="slide"
          onRequestClose={() => setShowProfileStatusSheet(false)}
        >
          <Pressable style={homeStyles.sheetBackdrop} onPress={() => setShowProfileStatusSheet(false)}>
            <Pressable style={[homeStyles.sheetContainer, { maxHeight: "90%" }]} onPress={() => {}}>
              <View style={homeStyles.sheetHandle} />
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={homeStyles.sheetTitle}>
                  {isNewlyApproved && !isGymPending ? "You’re approved" : "Profile status"}
                </Text>
                <Text style={homeStyles.sheetSub}>
                  {isNewlyApproved && !isGymPending
                    ? `${resolvedGymName} confirmed your profile.`
                    : "Usually ~2 hours, at most 24. Nothing else needed."}
                </Text>

                {isGymPending && (
                  <View style={homeStyles.timelineBox}>
                    <View style={homeStyles.timelineRow}>
                      <View style={[homeStyles.tlDot, homeStyles.tlDotDone]}>
                        <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                      </View>
                      <Text style={homeStyles.tlTextDone}>Payment received</Text>
                    </View>
                    <View style={homeStyles.timelineRow}>
                      <View style={[homeStyles.tlDot, homeStyles.tlDotDone]}>
                        <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                      </View>
                      <Text style={homeStyles.tlTextDone}>Details sent to the gym</Text>
                    </View>
                    <View style={homeStyles.timelineRow}>
                      <View style={[homeStyles.tlDot, homeStyles.tlDotCurrent]} />
                      <Text style={homeStyles.tlTextCurrent}>Gym is confirming you as a new member</Text>
                    </View>
                    <View style={homeStyles.timelineRow}>
                      <View style={homeStyles.tlDot} />
                      <Text style={homeStyles.tlTextMuted}>Approved. Booking opens</Text>
                    </View>
                  </View>
                )}

                <View style={homeStyles.secHeaderRow}>
                  <Text style={homeStyles.secHeaderText}>Your details</Text>
                  <Pressable onPress={handleOpenEditDetails}>
                    <Text style={homeStyles.secEditBtn}>Edit</Text>
                  </Pressable>
                </View>

                {[
                  { label: "Full name", val: displayName || "Not provided", icon: "person-outline" as const },
                  { label: "Email", val: displayEmail || "Not provided", icon: "mail-outline" as const },
                  { label: "Mobile number", val: displayPhone || "Not provided", icon: "phone-portrait-outline" as const },
                  { label: "Date of birth", val: displayDob || "Not provided", icon: "calendar-outline" as const },
                  { label: "Address", val: displayAddress || "Not provided", icon: "location-outline" as const },
                ].map((item, idx, arr) => (
                  <View
                    key={item.label}
                    style={[homeStyles.detailRow, idx === arr.length - 1 && { borderBottomWidth: 0 }]}
                  >
                    <Ionicons name={item.icon} size={18} color="#1F7A3F" />
                    <View style={{ flex: 1 }}>
                      <Text style={homeStyles.detailLabel}>{item.label}</Text>
                      <Text style={homeStyles.detailVal}>{item.val}</Text>
                    </View>
                  </View>
                ))}

                <Text style={[homeStyles.secHeaderText, { marginTop: 18 }]}>Optional</Text>
                <Pressable
                  style={homeStyles.photoPickCard}
                  onPress={handlePickPhoto}
                  disabled={uploadingPhoto}
                >
                  <View style={[homeStyles.photoAvatarWrap, !!storeAvatarUrl && homeStyles.photoAvatarWrapHas]}>
                    {uploadingPhoto ? (
                      <ActivityIndicator color="#1F7A3F" />
                    ) : storeAvatarUrl ? (
                      <Image source={{ uri: storeAvatarUrl }} style={homeStyles.photoAvatarImg} />
                    ) : (
                      <Ionicons name="camera-outline" size={22} color="#1F7A3F" />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={homeStyles.photoCardTitle}>
                      {storeAvatarUrl ? "Photo added. Thank you" : "Add a clear photo"}
                    </Text>
                    <Text style={homeStyles.photoCardSub}>Helps the gym approve you faster.</Text>
                  </View>
                </Pressable>

                <Pressable
                  style={homeStyles.sheetPrimaryBtn}
                  onPress={() => setShowProfileStatusSheet(false)}
                >
                  <Text style={homeStyles.sheetPrimaryBtnText}>
                    {isNewlyApproved && !isGymPending ? "Start booking" : "Done"}
                  </Text>
                </Pressable>
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>

        {/* SHEET 3: CHECK / EDIT YOUR DETAILS */}
        <Modal
          visible={showEditDetailsModal}
          transparent
          animationType="slide"
          onRequestClose={() => setShowEditDetailsModal(false)}
        >
          <Pressable style={homeStyles.sheetBackdrop} onPress={() => setShowEditDetailsModal(false)}>
            <Pressable style={[homeStyles.sheetContainer, { maxHeight: "90%" }]} onPress={() => {}}>
              <View style={homeStyles.sheetHandle} />
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={homeStyles.sheetTitle}>Check your details</Text>
                <Text style={homeStyles.sheetSub}>These go to the gym for verification.</Text>

                {editError && (
                  <View style={homeStyles.editErrorBox}>
                    <Text style={homeStyles.editErrorText}>{editError}</Text>
                  </View>
                )}

                <Text style={homeStyles.inputLabel}>Full name</Text>
                <TextInput
                  style={homeStyles.inputField}
                  value={editForm.name}
                  onChangeText={(v) => setEditForm((p) => ({ ...p, name: v }))}
                  placeholder="Full name"
                  placeholderTextColor="#8A9B8F"
                />

                <Text style={homeStyles.inputLabel}>Email</Text>
                <View style={[homeStyles.inputField, { justifyContent: "center", opacity: 0.7 }]}>
                  <Text style={{ color: "#4A5C50", fontSize: 14 }}>{displayEmail || "No email"}</Text>
                </View>

                <Text style={homeStyles.inputLabel}>Mobile number</Text>
                <TextInput
                  style={homeStyles.inputField}
                  value={editForm.phone}
                  onChangeText={(v) => setEditForm((p) => ({ ...p, phone: v }))}
                  placeholder="+91 98765 43210"
                  placeholderTextColor="#8A9B8F"
                  keyboardType="phone-pad"
                />

                <Text style={homeStyles.inputLabel}>Date of birth (DD/MM/YYYY)</Text>
                <TextInput
                  style={homeStyles.inputField}
                  value={editForm.dob}
                  onChangeText={(v) => setEditForm((p) => ({ ...p, dob: v }))}
                  placeholder="14/08/1998"
                  placeholderTextColor="#8A9B8F"
                />

                <Text style={homeStyles.inputLabel}>Address</Text>
                <TextInput
                  style={[homeStyles.inputField, { height: 72, textAlignVertical: "top", paddingTop: 12 }]}
                  value={editForm.address}
                  onChangeText={(v) => setEditForm((p) => ({ ...p, address: v }))}
                  placeholder="House/street, city, state"
                  placeholderTextColor="#8A9B8F"
                  multiline
                />

                <Pressable
                  style={[homeStyles.sheetPrimaryBtn, savingDetails && { opacity: 0.65 }]}
                  onPress={handleSaveDetails}
                  disabled={savingDetails}
                >
                  <Text style={homeStyles.sheetPrimaryBtnText}>
                    {savingDetails ? "Saving..." : "Save details"}
                  </Text>
                </Pressable>
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>

        {statusToast && (
          <View style={homeStyles.statusToast} pointerEvents="none">
            <Text style={homeStyles.statusToastText}>{statusToast}</Text>
          </View>
        )}
      </SafeAreaView>
    </SwipeableTabScreen>
  );
}

const homeStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F8F5",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  hd: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  hdSmall: {
    color: "#66756B",
    fontSize: 14,
    fontWeight: "400",
  },
  hdTitle: {
    color: "#0F2417",
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.6,
    marginTop: 2,
  },
  hdRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1.5,
    borderColor: "#F0D58A",
    backgroundColor: "#FFF4D9",
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 9999,
  },
  pillText: {
    color: "#8A5A00",
    fontSize: 13,
    fontWeight: "700",
  },
  ibAv: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#E8F4EA",
    alignItems: "center",
    justifyContent: "center",
  },
  ibAvText: {
    color: "#1F7A3F",
    fontWeight: "700",
    fontSize: 16,
  },

  // HERO CARD
  hero: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#1F7A3F",
    borderRadius: 28,
    padding: 22,
    marginBottom: 14,
    shadowColor: "#1F7A3F",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 8,
  },
  heroDecoCircle: {
    position: "absolute",
    right: -70,
    top: -70,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  heroEyeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  eye: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: "rgba(255,255,255,0.8)",
  },
  sam: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    backgroundColor: "rgba(255,255,255,0.18)",
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 9999,
    overflow: "hidden",
    color: "#FFFFFF",
  },
  heroGymRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  heroH2: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  heroLogo: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#2B8A4B",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.4)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  heroStats: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 18,
  },
  heroStatSmall: {
    fontSize: 13,
    color: "rgba(255,255,255,0.8)",
    marginBottom: 4,
  },
  heroBig: {
    fontSize: 42,
    fontWeight: "700",
    color: "#FFFFFF",
    lineHeight: 46,
  },
  heroBigSpan: {
    fontSize: 20,
    fontWeight: "500",
    color: "rgba(255,255,255,0.7)",
  },
  dash: {
    flexDirection: "row",
    gap: 5,
    marginVertical: 16,
  },
  dashItem: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.3)",
  },
  dashItemFilled: {
    backgroundColor: "#8DBE2A",
  },
  cr: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  coin: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#F5C84B",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  coinText: {
    color: "#7A5600",
    fontSize: 12,
    fontWeight: "700",
  },
  crText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
  },
  crLink: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  wbtn: {
    width: "100%",
    height: 52,
    borderRadius: 9999,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  wbtnText: {
    color: "#1F7A3F",
    fontWeight: "700",
    fontSize: 16,
  },

  // CARDS GENERAL
  card: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E3E9E0",
    borderRadius: 24,
    padding: 18,
    marginBottom: 14,
    shadowColor: "rgba(15,36,23,0.08)",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 2,
  },
  lab: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: "#66756B",
  },
  cardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  cardH3: {
    fontSize: 20,
    fontWeight: "700",
    color: "#0F2417",
    letterSpacing: -0.2,
  },
  btn: {
    backgroundColor: "#1F7A3F",
    borderRadius: 9999,
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
  lnkText: {
    color: "#1F7A3F",
    fontWeight: "700",
    fontSize: 14,
  },

  // TODAY CARD
  todayRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    gap: 10,
  },
  todayIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#F6F8F5",
    alignItems: "center",
    justifyContent: "center",
  },
  todayTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0F2417",
    flex: 1,
  },
  todaySub: {
    fontSize: 12,
    color: "#66756B",
    marginTop: 2,
  },

  // JOURNEY CARD
  journeyLab: {
    fontSize: 13,
    color: "#66756B",
  },
  journeyMonth: {
    fontSize: 22,
    fontWeight: "700",
    color: "#0F2417",
    marginTop: 2,
  },
  journeyMonthSub: {
    fontSize: 16,
    color: "#66756B",
    fontWeight: "500",
  },
  tag: {
    backgroundColor: "#E8F4EA",
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 9999,
  },
  tagText: {
    color: "#1F7A3F",
    fontWeight: "700",
    fontSize: 13,
  },
  seg: {
    flexDirection: "row",
    gap: 5,
    marginVertical: 14,
  },
  segItem: {
    flex: 1,
    height: 5,
    borderRadius: 5,
    backgroundColor: "#E3E9E0",
  },
  segItemOn: {
    backgroundColor: "#1F7A3F",
  },
  two: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#E3E9E0",
    paddingTop: 14,
  },
  twoLab: {
    fontSize: 13,
    color: "#66756B",
    marginBottom: 4,
  },
  twoVal: {
    fontSize: 26,
    fontWeight: "700",
    color: "#0F2417",
  },

  // REFER & EARN
  refCard: {
    backgroundColor: "#E8F4EA",
    borderColor: "transparent",
  },
  refH3: {
    fontSize: 20,
    fontWeight: "700",
    color: "#1F7A3F",
  },
  refSub: {
    fontSize: 13,
    color: "#66756B",
    marginTop: 3,
  },

  // HOW IT WORKS
  step: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
    marginTop: 14,
  },
  stepNum: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#E8F4EA",
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumText: {
    color: "#1F7A3F",
    fontWeight: "700",
    fontSize: 14,
  },
  stepTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F2417",
  },
  stepDesc: {
    fontSize: 13,
    color: "#66756B",
    marginTop: 2,
    lineHeight: 18,
  },

  // BENTO UPCOMING SECTION
  upcomingSection: {
    marginBottom: 16,
  },
  upcomingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
    marginLeft: 4,
  },
  upcomingTitle: {
    color: "#0F2417",
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  bentoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
  },
  bentoCard: {
    width: "48.2%",
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E3E9E0",
    shadowColor: "rgba(15,36,23,0.06)",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 2,
  },
  bentoCardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.985 }],
  },
  bentoTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  bentoIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  lockPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#1F2520",
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 9999,
  },
  lockPillText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
  },
  bentoCardTitle: {
    color: "#0F2417",
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 3,
  },
  bentoCardSub: {
    color: "#66756B",
    fontSize: 12,
    lineHeight: 16,
  },

  // ACCORDIONS
  accordionItem: {
    borderTopWidth: 1,
    borderTopColor: "#E3E9E0",
    paddingVertical: 12,
  },
  accordionSummary: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  accordionSummaryText: {
    fontSize: 14.5,
    fontWeight: "600",
    color: "#0F2417",
    flex: 1,
    paddingRight: 10,
  },
  accordionToggle: {
    fontSize: 18,
    color: "#66756B",
    fontWeight: "500",
  },
  accordionBody: {
    marginTop: 8,
  },
  accordionBodyText: {
    fontSize: 13.5,
    color: "#66756B",
    lineHeight: 19,
  },

  // STICKY BOTTOM GUEST BAR
  floatingBar: {
    position: "absolute",
    left: 16,
    right: 16,
    backgroundColor: "#0F2417",
    borderRadius: 18,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 18,
    elevation: 10,
  },
  floatingBarText: {
    flex: 1,
    color: "#F6F8F5",
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 17,
  },
  floatingBarBtn: {
    backgroundColor: "#8DBE2A",
    borderRadius: 9999,
    paddingVertical: 9,
    paddingHorizontal: 16,
  },
  floatingBarBtnText: {
    color: "#0F2417",
    fontWeight: "700",
    fontSize: 13,
  },

  // APPROVAL STATUS BANNER & PENDING STATES
  reviewBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FFF4DF",
    borderWidth: 1,
    borderColor: "#F3DCAA",
    borderRadius: 22,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginBottom: 14,
  },
  reviewBannerOk: {
    backgroundColor: "#E9F6EC",
    borderColor: "#C7E8CE",
  },
  reviewDotWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#B7791F",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  reviewDotPulse: {
    position: "absolute",
    inset: -3,
    borderRadius: 22,
    borderWidth: 1.5,
  },
  reviewBannerTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F2417",
    letterSpacing: -0.2,
  },
  reviewBannerSub: {
    fontSize: 12,
    color: "#66756B",
    marginTop: 2,
    lineHeight: 16,
  },
  wbtnWait: {
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  wbtnWaitInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  wbtnWaitText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
  },
  btnWaitTint: {
    backgroundColor: "#E9F6EC",
  },

  // REVIEW / PROFILE STATUS SHEETS
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(8,20,12,0.55)",
    justifyContent: "flex-end",
  },
  sheetContainer: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 28,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 9,
    backgroundColor: "#E2E9E3",
    alignSelf: "center",
    marginBottom: 18,
  },
  sheetClockBadge: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: "#FFF4DF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 23,
    fontWeight: "700",
    color: "#0F2417",
    letterSpacing: -0.6,
  },
  sheetSub: {
    fontSize: 14,
    color: "#66756B",
    marginTop: 6,
    marginBottom: 16,
    lineHeight: 20,
  },
  etaGrid: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 14,
  },
  etaCard: {
    flex: 1,
    backgroundColor: "#F5F8F4",
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  etaLabel: {
    fontSize: 11,
    color: "#76867B",
    letterSpacing: 1.1,
    textTransform: "uppercase",
    fontWeight: "600",
  },
  etaVal: {
    fontSize: 20,
    fontWeight: "700",
    color: "#0F2417",
    marginTop: 2,
  },
  noticeTint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#E9F6EC",
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  noticeTintText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "600",
    color: "#1F7A3F",
  },
  sheetPrimaryBtn: {
    height: 54,
    borderRadius: 18,
    backgroundColor: "#1F7A3F",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  sheetPrimaryBtnText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  sheetSecondaryBtn: {
    height: 50,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: "#E2E9E3",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  sheetSecondaryBtnText: {
    color: "#1F7A3F",
    fontSize: 15,
    fontWeight: "700",
  },
  timelineBox: {
    gap: 10,
    marginBottom: 4,
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  tlDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#E2E9E3",
    alignItems: "center",
    justifyContent: "center",
  },
  tlDotDone: {
    backgroundColor: "#1F7A3F",
  },
  tlDotCurrent: {
    backgroundColor: "#B7791F",
  },
  tlTextDone: {
    fontSize: 14,
    color: "#0F2417",
    fontWeight: "500",
  },
  tlTextCurrent: {
    fontSize: 14,
    color: "#0F2417",
    fontWeight: "700",
  },
  tlTextMuted: {
    fontSize: 14,
    color: "#76867B",
  },
  secHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 20,
    marginBottom: 6,
  },
  secHeaderText: {
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    color: "#76867B",
    fontWeight: "700",
  },
  secEditBtn: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#1F7A3F",
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E9E3",
  },
  detailLabel: {
    fontSize: 11.5,
    color: "#76867B",
  },
  detailVal: {
    fontSize: 14.5,
    fontWeight: "600",
    color: "#0F2417",
    marginTop: 1,
  },
  photoPickCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "#F5F8F4",
    borderRadius: 18,
    padding: 12,
    marginTop: 8,
  },
  photoAvatarWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#E9F6EC",
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: "#6BCB77",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  photoAvatarWrapHas: {
    borderStyle: "solid",
    borderColor: "#1F7A3F",
  },
  photoAvatarImg: {
    width: "100%",
    height: "100%",
  },
  photoCardTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F2417",
  },
  photoCardSub: {
    fontSize: 12.5,
    color: "#76867B",
    marginTop: 2,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: "#76867B",
    marginTop: 12,
    marginBottom: 4,
  },
  inputField: {
    height: 48,
    borderWidth: 1.5,
    borderColor: "#E2E9E3",
    borderRadius: 14,
    backgroundColor: "#F5F8F4",
    paddingHorizontal: 14,
    fontSize: 15,
    color: "#0F2417",
  },
  editErrorBox: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 4,
  },
  editErrorText: {
    fontSize: 13,
    color: "#B91C1C",
    fontWeight: "600",
  },
  statusToast: {
    position: "absolute",
    bottom: 95,
    alignSelf: "center",
    backgroundColor: "#0F2417",
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 99,
  },
  statusToastText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontWeight: "700",
  },
});