import { Dimensions } from "react-native";

// A phone's window, so a collected tree's metrics are known values.
const PHONE_METRICS = { width: 390, height: 1334, scale: 2, fontScale: 2 };
Dimensions.set({ window: PHONE_METRICS, screen: PHONE_METRICS });

// Zero insets unless a suite sets its own (`jest.mocked(useSafeAreaInsets)`).
jest.mock("react-native-safe-area-context", () =>
  require("react-native-safe-area-context/jest/mock").default,
);
