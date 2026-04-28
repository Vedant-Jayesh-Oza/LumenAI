/**
 * Sole owner of `@react-pdf/renderer` JSX.
 * Imported lazily by the spec page so the heavy renderer never enters the
 * server bundle and never ships on first paint.
 */
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";

import {
  PRD_SECTION_LABEL,
  PRD_SECTION_ORDER,
  type PrdSectionKey,
} from "@/components/spec/PrdEditor";
import type { Feature } from "@/types";

const FRAUNCES_400 =
  "https://cdn.jsdelivr.net/fontsource/fonts/fraunces@latest/latin-400-normal.ttf";
const FRAUNCES_600 =
  "https://cdn.jsdelivr.net/fontsource/fonts/fraunces@latest/latin-600-normal.ttf";
const IBM_PLEX_400 =
  "https://cdn.jsdelivr.net/fontsource/fonts/ibm-plex-sans@latest/latin-400-normal.ttf";
const IBM_PLEX_500 =
  "https://cdn.jsdelivr.net/fontsource/fonts/ibm-plex-sans@latest/latin-500-normal.ttf";
const IBM_PLEX_MONO =
  "https://cdn.jsdelivr.net/fontsource/fonts/ibm-plex-mono@latest/latin-400-normal.ttf";

let fontsRegistered = false;
function ensureFonts(): void {
  if (fontsRegistered) return;
  Font.register({
    family: "Fraunces",
    fonts: [
      { src: FRAUNCES_400, fontWeight: 400 },
      { src: FRAUNCES_600, fontWeight: 600 },
    ],
  });
  Font.register({
    family: "IBM Plex Sans",
    fonts: [
      { src: IBM_PLEX_400, fontWeight: 400 },
      { src: IBM_PLEX_500, fontWeight: 500 },
    ],
  });
  Font.register({
    family: "IBM Plex Mono",
    fonts: [{ src: IBM_PLEX_MONO, fontWeight: 400 }],
  });
  // Disable hyphenation — preserves citations and product names verbatim.
  Font.registerHyphenationCallback((word) => [word]);
  fontsRegistered = true;
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 56,
    paddingBottom: 64,
    paddingHorizontal: 56,
    fontFamily: "IBM Plex Sans",
    fontSize: 10.5,
    color: "#1B2D50",
    lineHeight: 1.55,
  },
  cover: {
    marginBottom: 28,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: "#E0E5EC",
    borderBottomStyle: "solid",
  },
  eyebrow: {
    fontFamily: "IBM Plex Mono",
    fontSize: 8.5,
    color: "#6B7280",
    letterSpacing: 1.4,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  title: {
    fontFamily: "Fraunces",
    fontWeight: 600,
    fontSize: 24,
    color: "#0F1B33",
    marginBottom: 6,
    lineHeight: 1.2,
  },
  meta: {
    fontFamily: "IBM Plex Mono",
    fontSize: 9,
    color: "#6B7280",
  },
  sectionWrap: {
    marginBottom: 18,
  },
  sectionEyebrow: {
    fontFamily: "IBM Plex Mono",
    fontSize: 8,
    color: "#6B7280",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  sectionHeading: {
    fontFamily: "Fraunces",
    fontWeight: 600,
    fontSize: 14,
    color: "#0F1B33",
    marginBottom: 8,
  },
  paragraph: {
    fontFamily: "IBM Plex Sans",
    fontSize: 10.5,
    color: "#1B2D50",
    marginBottom: 6,
  },
  bulletRow: {
    flexDirection: "row",
    marginBottom: 3,
  },
  bulletGlyph: {
    width: 12,
    fontSize: 10.5,
    color: "#6B7280",
  },
  bulletText: {
    flex: 1,
    fontFamily: "IBM Plex Sans",
    fontSize: 10.5,
    color: "#1B2D50",
  },
  pre: {
    fontFamily: "IBM Plex Mono",
    fontSize: 9,
    color: "#1B2D50",
    backgroundColor: "#F5F6F8",
    padding: 8,
    borderRadius: 4,
    marginBottom: 6,
  },
  citation: {
    fontFamily: "IBM Plex Mono",
    fontSize: 8.5,
    color: "#23519A",
  },
  footer: {
    position: "absolute",
    bottom: 28,
    left: 56,
    right: 56,
    fontFamily: "IBM Plex Mono",
    fontSize: 8,
    color: "#9AA1AC",
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

type Block =
  | { kind: "p"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "pre"; text: string };

function stripInline(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "$1")
    .replace(/_(.+?)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1");
}

function parseSection(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.split("\n");
  let preBuf: string[] | null = null;
  let paraBuf: string[] = [];

  const flushPara = () => {
    if (paraBuf.length === 0) return;
    blocks.push({ kind: "p", text: stripInline(paraBuf.join(" ").trim()) });
    paraBuf = [];
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (preBuf !== null) {
      if (line.startsWith("```")) {
        blocks.push({ kind: "pre", text: preBuf.join("\n") });
        preBuf = null;
      } else {
        preBuf.push(line);
      }
      continue;
    }
    if (line.startsWith("```")) {
      flushPara();
      preBuf = [];
      continue;
    }
    if (line.trim() === "") {
      flushPara();
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      flushPara();
      blocks.push({
        kind: "bullet",
        text: stripInline(line.replace(/^\s*[-*]\s+/, "")),
      });
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      flushPara();
      blocks.push({
        kind: "bullet",
        text: stripInline(line.replace(/^\s*\d+\.\s+/, "")),
      });
      continue;
    }
    if (/^\s*#{1,6}\s+/.test(line)) {
      flushPara();
      blocks.push({
        kind: "p",
        text: stripInline(line.replace(/^\s*#{1,6}\s+/, "")),
      });
      continue;
    }
    if (/^\s*\|/.test(line)) {
      // Render markdown tables as monospace pre-formatted blocks.
      flushPara();
      blocks.push({ kind: "pre", text: line });
      continue;
    }
    paraBuf.push(line);
  }
  flushPara();
  if (preBuf !== null) blocks.push({ kind: "pre", text: preBuf.join("\n") });
  return blocks;
}

const CITATION_RE = /\[signal:([A-Za-z0-9-]+)\]/g;

function renderInline(text: string, keyBase: string) {
  if (!CITATION_RE.test(text)) {
    CITATION_RE.lastIndex = 0;
    return <Text>{text}</Text>;
  }
  CITATION_RE.lastIndex = 0;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = CITATION_RE.exec(text)) !== null) {
    if (match.index > cursor) {
      parts.push(
        <Text key={`${keyBase}-t-${i}`}>{text.slice(cursor, match.index)}</Text>
      );
    }
    parts.push(
      <Text key={`${keyBase}-c-${i}`} style={styles.citation}>
        {" [source]"}
      </Text>
    );
    cursor = match.index + match[0].length;
    i += 1;
  }
  if (cursor < text.length) {
    parts.push(<Text key={`${keyBase}-t-end`}>{text.slice(cursor)}</Text>);
  }
  return <Text>{parts}</Text>;
}

export type PrdPdfDocumentProps = {
  feature: Feature;
  sections: Partial<Record<PrdSectionKey, string>>;
  generatedAt?: string;
};

export function PrdPdfDocument({
  feature,
  sections,
  generatedAt,
}: PrdPdfDocumentProps) {
  ensureFonts();
  const stamp = generatedAt ?? new Date().toISOString().slice(0, 10);

  return (
    <Document
      title={`${feature.name} — PRD`}
      author="Lumen"
      subject="Product Requirements Document"
    >
      <Page size="LETTER" style={styles.page}>
        <View style={styles.cover}>
          <Text style={styles.eyebrow}>M4 · Spec generation</Text>
          <Text style={styles.title}>{feature.name}</Text>
          <Text style={styles.meta}>
            RICE {feature.rice_score.toFixed(1)} · {feature.okr_alignment} OKR · {feature.roadmap_slot} · generated {stamp}
          </Text>
        </View>

        {PRD_SECTION_ORDER.map((key, idx) => {
          const md = sections[key];
          if (!md) return null;
          const blocks = parseSection(md);
          return (
            <View key={key} style={styles.sectionWrap} wrap={false}>
              <Text style={styles.sectionEyebrow}>
                {String(idx + 1).padStart(2, "0")}
              </Text>
              <Text style={styles.sectionHeading}>
                {PRD_SECTION_LABEL[key]}
              </Text>
              {blocks.map((b, i) => {
                if (b.kind === "p") {
                  return (
                    <View key={`${key}-${i}`} style={styles.paragraph}>
                      {renderInline(b.text, `${key}-${i}`)}
                    </View>
                  );
                }
                if (b.kind === "bullet") {
                  return (
                    <View key={`${key}-${i}`} style={styles.bulletRow}>
                      <Text style={styles.bulletGlyph}>•</Text>
                      <View style={styles.bulletText}>
                        {renderInline(b.text, `${key}-${i}`)}
                      </View>
                    </View>
                  );
                }
                return (
                  <Text key={`${key}-${i}`} style={styles.pre}>
                    {b.text}
                  </Text>
                );
              })}
            </View>
          );
        })}

        <Text
          style={styles.footer}
          render={({ pageNumber, totalPages }) =>
            `Lumen · ${feature.name} · page ${pageNumber} of ${totalPages}`
          }
          fixed
        />
      </Page>
    </Document>
  );
}

export default PrdPdfDocument;
