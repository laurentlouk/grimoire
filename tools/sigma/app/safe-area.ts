/**
 * react-native-safe-area-context, when the app has it: one guarded require
 * for the whole capture. The decorator keeps a component inside the safe area
 * with its hook; the window reads the insets it measured at launch. Null when
 * the app does not depend on it.
 */

type Insets = { top: number; right: number; bottom: number; left: number };

export type SafeAreaModule = {
  useSafeAreaInsets?: () => Insets;
  initialWindowMetrics?: { insets?: Partial<Insets> } | null;
};

let loaded: SafeAreaModule | null = null;
try {
  loaded = require("react-native-safe-area-context") as SafeAreaModule;
} catch {
  loaded = null;
}

export const safeAreaContext: SafeAreaModule | null = loaded;
