import { Text } from "../text";

export interface PillProps {
  /** What the pill says. */
  label: string;
  variant?: "time" | "XP";
  size?: number;
  tone?: "warm" | "cool";
  className?: string;
  onPress: (label: string) => void;
}

/** A rounded label. */
export const Pill = ({
  label,
  variant = "time",
  size = 12,
  tone: color = "warm",
  className,
}: PillProps) => (
  <div
    className={`flex rounded-full ${className ?? ""}`}
    style={{ borderRadius: 9999, opacity: 0.5 }}
    data-color={color}
  >
    <Text className={variant === "XP" ? "font-bold text-black" : "text-black"}>
      {`${label} ${size}`}
    </Text>
  </div>
);
