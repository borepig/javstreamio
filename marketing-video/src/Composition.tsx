import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Composition,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const FONT = "Lato, sans-serif";
const GOLD = "#f5b84c";
const INK = "#e8eaed";
const MUTED = "#8b93a1";
const BG = "#0b0d10";

const CATEGORIES = [
  { name: "JAV Censored", note: "The whole board, not just the newest 15" },
  { name: "JAV Uncensored", note: "Every title, newest first" },
  { name: "Western", note: "Studio scenes with their covers" },
  { name: "Others", note: "FC2 and the rest of the library" },
  { name: "Hentai", note: "Series and episodes" },
  { name: "HK Cat III", note: "One copy of each film" },
  { name: "Korea Cat III", note: "A real cover comes first" },
  { name: "Japan Cat III", note: "The post image, then the card" },
  { name: "Japan Photo", note: "Gravure jackets" },
  { name: "France Cat III", note: "Covers that still load" },
  { name: "Cat III Others", note: "The rest of the forum" },
];

const INTRO = 90;
const HOLD = 36;
const OUTRO = 90;

const Stage: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <AbsoluteFill
      style={{
        background: BG,
        color: INK,
        fontFamily: FONT,
      }}
    >
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(900px 500px at 50% 18%, rgba(245,184,76,0.16), transparent 70%)",
        }}
      />
      {children}
    </AbsoluteFill>
  );
};

const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });
  const rise = interpolate(frame, [0, 16], [24, 0], { extrapolateRight: "clamp" });
  return (
    <Stage>
      <AbsoluteFill
        style={{
          justifyContent: "center",
          padding: "0 120px",
          opacity,
          transform: `translateY(${rise}px)`,
        }}
      >
        <div style={{ color: GOLD, fontSize: 28, letterSpacing: 6, textTransform: "uppercase" }}>
          Premium
        </div>
        <div style={{ fontSize: 92, fontWeight: 700, letterSpacing: -1, marginTop: 12 }}>
          The full library
        </div>
        <div style={{ fontSize: 44, color: MUTED, marginTop: 18 }}>
          Eleven catalogs. No 15-title cap.
        </div>
      </AbsoluteFill>
    </Stage>
  );
};

const CategoryCard: React.FC<{ name: string; note: string; index: number }> = ({
  name,
  note,
  index,
}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 8, HOLD - 8, HOLD], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const rise = interpolate(frame, [0, 10], [28, 0], { extrapolateRight: "clamp" });
  return (
    <Stage>
      <AbsoluteFill
        style={{
          justifyContent: "center",
          padding: "0 120px",
          opacity,
          transform: `translateY(${rise}px)`,
        }}
      >
        <div style={{ color: GOLD, fontSize: 28, letterSpacing: 4 }}>
          {String(index + 1).padStart(2, "0")} / {String(CATEGORIES.length).padStart(2, "0")}
        </div>
        <div style={{ fontSize: 96, fontWeight: 700, letterSpacing: -1, marginTop: 16 }}>
          {name}
        </div>
        <div style={{ fontSize: 44, color: MUTED, marginTop: 16 }}>{note}</div>
      </AbsoluteFill>
    </Stage>
  );
};

const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });
  return (
    <Stage>
      <AbsoluteFill style={{ justifyContent: "center", padding: "0 120px", opacity }}>
        <div style={{ color: GOLD, fontSize: 28, letterSpacing: 6, textTransform: "uppercase" }}>
          Premium membership
        </div>
        <div style={{ fontSize: 84, fontWeight: 700, letterSpacing: -1, marginTop: 14 }}>
          Paste your key. Open Stremio.
        </div>
        <div style={{ fontSize: 44, color: MUTED, marginTop: 18 }}>javstremio.ddns.net</div>
      </AbsoluteFill>
    </Stage>
  );
};

export const PremiumPreview: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: BG }}>
      <Audio src={staticFile("bed.wav")} volume={0.45} />
      <Sequence durationInFrames={INTRO} premountFor={fps}>
        <Intro />
      </Sequence>
      {CATEGORIES.map((category, index) => (
        <Sequence
          key={category.name}
          from={INTRO + index * HOLD}
          durationInFrames={HOLD}
          premountFor={fps}
        >
          <CategoryCard name={category.name} note={category.note} index={index} />
        </Sequence>
      ))}
      <Sequence from={INTRO + CATEGORIES.length * HOLD} durationInFrames={OUTRO} premountFor={fps}>
        <Outro />
      </Sequence>
    </AbsoluteFill>
  );
};

export const MyComposition = () => {
  return (
    <Composition
      id="PremiumPreview"
      component={PremiumPreview}
      durationInFrames={INTRO + CATEGORIES.length * HOLD + OUTRO}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};
