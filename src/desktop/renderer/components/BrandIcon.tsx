import iconUrl from "../../../../assets/icon.svg?url";

export function BrandIcon({
  decorative = false,
  large = false,
}: {
  decorative?: boolean;
  large?: boolean;
}) {
  return (
    <img
      alt={decorative ? "" : "Open Kanban"}
      className={`brand-icon${large ? " brand-icon--large" : ""}`}
      src={iconUrl}
    />
  );
}
