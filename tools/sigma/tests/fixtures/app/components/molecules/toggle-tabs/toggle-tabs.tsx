import { memo } from "react";
import { Pill } from "../../atoms/pill";
import { Text } from "../../atoms/text";
import { cn } from "../../../utils/cn";

type Props = {
  tabs: [string, string];
  active: 0 | 1;
  disabled?: boolean;
};

export const ToggleTabs = memo(function ToggleTabs(props: Props) {
  const { disabled = false } = props;
  return (
    <div className={cn("flex-row gap-2", disabled && "opacity-50")}>
      {props.tabs.map((tab, index) => (
        <Pill
          key={tab}
          label={tab}
          variant={index === props.active ? "XP" : "time"}
          onPress={() => undefined}
        />
      ))}
      <Text className="text-[#fff]">{props.tabs.length}</Text>
    </div>
  );
});
