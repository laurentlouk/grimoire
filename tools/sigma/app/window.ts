import { Dimensions, PixelRatio } from "react-native";
import type { WindowMetrics } from "./types";

/**
 * The window a tree is measured in: its size in points, its density, its font
 * scale, and the safe area's insets when react-native-safe-area-context gives
 * them (its `initialWindowMetrics`, read once at launch). The insets say which
 * rows of a device's screenshot are the status bar and the home indicator.
 */

type Insets = { top: number; right: number; bottom: number; left: number };
type SafeAreaModule = { initialWindowMetrics?: { insets?: Partial<Insets> } | null };

let safeArea: SafeAreaModule | null = null;
try {
  safeArea = require("react-native-safe-area-context") as SafeAreaModule;
} catch {
  safeArea = null;
}

const insetsOf = (module: SafeAreaModule | null): Insets | null => {
  const insets = module?.initialWindowMetrics?.insets;
  if (!insets) return null;
  const side = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return {
    top: side(insets.top),
    right: side(insets.right),
    bottom: side(insets.bottom),
    left: side(insets.left),
  };
};

/** The window's metrics now; `module` stands in for react-native-safe-area-context in a test. */
export const windowMetrics = (
  module: SafeAreaModule | null = safeArea,
): WindowMetrics => {
  const window = Dimensions.get("window");
  const insets = insetsOf(module);
  return {
    width: window.width,
    height: window.height,
    scale: PixelRatio.get(),
    fontScale: PixelRatio.getFontScale(),
    ...(insets === null ? {} : { insets }),
  };
};
