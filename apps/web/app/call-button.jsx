import { Icon } from "./icons";

export function CallButton({
  name,
  label,
  pressed,
  disabled,
  onClick,
  tone = "neutral",
}) {
  return (
    <button
      type="button"
      className={"callButton " + tone}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={name} size={19} />
    </button>
  );
}
