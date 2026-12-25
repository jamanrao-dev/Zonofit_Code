import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { computeDisplayPlans, type DisplayPlan } from "../lib/pricingEngine";

interface GymPlansModalProps {
  visible: boolean;
  gymName: string;
  gymArea?: string;
  monthlyPrice: number;
  onClose: () => void;
  onSelectPlan?: (plan: DisplayPlan) => void;
}

export function GymPlansModal({
  visible,
  gymName,
  gymArea,
  monthlyPrice,
  onClose,
  onSelectPlan,
}: GymPlansModalProps) {
  const [tab, setTab] = useState<"trial" | "membership">("membership");
  const [pickedTier, setPickedTier] = useState<string | null>(null);
  const plans = useMemo(() => computeDisplayPlans(monthlyPrice), [monthlyPrice]);
  const visiblePlans = tab === "trial" ? plans.slice(0, 2) : plans.slice(2);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>PLANS AT THIS GYM</Text>
              <Text style={styles.title}>{gymName}</Text>
              <Text style={styles.sub}>
                {gymArea ? `${gymArea} · ` : ""}GST included · 10 mandatory visits/mo
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          <View style={styles.toggle}>
            <Pressable
              style={[styles.tab, tab === "trial" && styles.tabActive]}
              onPress={() => setTab("trial")}
            >
              <Text style={[styles.tabText, tab === "trial" && styles.tabTextActive]}>
                Try First
              </Text>
            </Pressable>
            <Pressable
              style={[styles.tab, tab === "membership" && styles.tabActive]}
              onPress={() => setTab("membership")}
            >
              <Text style={[styles.tabText, tab === "membership" && styles.tabTextActive]}>
                Memberships
              </Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {visiblePlans.map((plan) => {
              const isPicked = pickedTier === plan.tier;
              const isPopular = plan.tier === "MONTHLY";
              return (
                <View
                  key={plan.tier}
                  style={[
                    styles.card,
                    isPopular && styles.cardPopular,
                    isPicked && styles.cardPicked,
                  ]}
                >
                  <Text style={[styles.cardName, isPopular && styles.textLight]}>
                    {plan.name}
                  </Text>
                  <Text style={[styles.cardPrice, isPopular && styles.textLight]}>
                    ₹{Math.round(plan.userPrice).toLocaleString("en-IN")}
                  </Text>
                  <Text style={[styles.cardSub, isPopular && styles.subLight]}>
                    {plan.visits} {plan.visits === 1 ? "visit" : "visits"}
                    {plan.mandatory > 0 ? ` · ${plan.mandatory} fixed` : ""}
                  </Text>
                  <Pressable
                    style={[
                      styles.chooseBtn,
                      isPopular && styles.chooseBtnPopular,
                      isPicked && styles.chooseBtnPicked,
                    ]}
                    onPress={() => {
                      setPickedTier(plan.tier);
                      onSelectPlan?.(plan);
                    }}
                  >
                    <Text
                      style={[
                        styles.chooseText,
                        isPicked && styles.chooseTextPicked,
                      ]}
                    >
                      {isPicked ? "Selected ✓" : "Choose Plan"}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 28, 20, 0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: "86%",
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 99,
    backgroundColor: "#d6dfd9",
    alignSelf: "center",
    marginBottom: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.1,
    color: "#5a6b60",
    marginBottom: 2,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    color: "#142219",
  },
  sub: {
    fontSize: 12.5,
    color: "#5a6b60",
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#f5f3ea",
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#142219",
  },
  toggle: {
    flexDirection: "row",
    alignSelf: "flex-start",
    backgroundColor: "#f1efe6",
    borderRadius: 999,
    padding: 4,
    marginBottom: 16,
    gap: 4,
  },
  tab: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  tabActive: {
    backgroundColor: "#111915",
  },
  tabText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#5a6b60",
  },
  tabTextActive: {
    color: "#ffffff",
  },
  row: {
    gap: 12,
    paddingRight: 8,
  },
  card: {
    width: 220,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#e2e9e3",
    backgroundColor: "#ffffff",
    padding: 16,
  },
  cardPopular: {
    backgroundColor: "#0a3d25",
    borderColor: "#0a3d25",
  },
  cardPicked: {
    borderWidth: 2,
    borderColor: "#0a3d25",
  },
  cardName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#142219",
    marginBottom: 6,
  },
  cardPrice: {
    fontSize: 28,
    fontWeight: "800",
    color: "#142219",
    marginBottom: 4,
  },
  cardSub: {
    fontSize: 12.5,
    color: "#5a6b60",
    marginBottom: 14,
  },
  textLight: {
    color: "#ffffff",
  },
  subLight: {
    color: "#c8e6d5",
  },
  chooseBtn: {
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#0a3d25",
    alignItems: "center",
    backgroundColor: "#ffffff",
  },
  chooseBtnPopular: {
    backgroundColor: "#8ce96c",
    borderColor: "#8ce96c",
  },
  chooseBtnPicked: {
    backgroundColor: "#0a3d25",
    borderColor: "#0a3d25",
  },
  chooseText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0a3d25",
  },
  chooseTextPicked: {
    color: "#ffffff",
  },
});
