import { Stack } from "expo-router";

export default function AppLayout() {
  return (
    <Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="guild" options={{ headerShown: false }} />
      <Stack.Screen
        name="profile"
        options={{ animation: "slide_from_right" }}
      />
      <Stack.Screen
        name="notifications"
        options={{ headerShown: false, presentation: "modal" }}
      />
      <Stack.Screen
        name="(picker-modal)"
        options={{ presentation: "formSheet" }}
      />
    </Stack>
  );
}
