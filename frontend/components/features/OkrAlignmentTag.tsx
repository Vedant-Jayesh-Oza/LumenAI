import { Badge } from "@/components/ui/Badge";
import type { OkrAlignment } from "@/types";

type Tone = NonNullable<Parameters<typeof Badge>[0]["tone"]>;

const toneFor: Record<OkrAlignment, Tone> = {
  direct: "green",
  indirect: "warn",
  none: "muted",
};

const labelFor: Record<OkrAlignment, string> = {
  direct: "Direct OKR",
  indirect: "Indirect OKR",
  none: "No OKR link",
};

type OkrAlignmentTagProps = {
  alignment: OkrAlignment;
  className?: string;
};

export function OkrAlignmentTag({ alignment, className }: OkrAlignmentTagProps) {
  return (
    <Badge tone={toneFor[alignment]} dot={alignment !== "none"} className={className}>
      {labelFor[alignment]}
    </Badge>
  );
}
