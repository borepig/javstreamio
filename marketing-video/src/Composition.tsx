import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Composition,
  Img,
  Series,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const GOLD = "#f5b84c";
const INK = "#e8eaed";
const MUTED = "#8b93a1";
const BG = "#0b0d10";
const FONT = "Inter, Segoe UI, sans-serif";

const Grid: React.FC<{ folder: string; name: string; start: number; count: number }> = ({
  folder,
  name,
  start,
  count,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const slice = durationInFrames / count;
  const index = Math.min(count - 1, Math.floor(frame / slice));
  const file = String(start + index).padStart(2, "0");
  return (
    <AbsoluteFill style={{ background: BG }}>
      <Img
        src={staticFile(`browse/${folder}/${file}.png`)}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
      <div
        style={{
          position: "absolute",
          left: "50%",
          bottom: 34,
          transform: "translateX(-50%)",
          background: "rgba(11,13,16,0.84)",
          color: GOLD,
          fontFamily: FONT,
          fontSize: 28,
          fontWeight: 700,
          padding: "10px 22px",
          borderRadius: 999,
        }}
      >
        {name}
      </div>
    </AbsoluteFill>
  );
};

const Detail: React.FC = () => {
  return (
    <AbsoluteFill style={{ background: BG }}>
      <Img
        src={staticFile("browse/jav-censored-detail.png")}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
      <div
        style={{
          position: "absolute",
          left: "50%",
          bottom: 34,
          transform: "translateX(-50%)",
          background: "rgba(11,13,16,0.84)",
          color: GOLD,
          fontFamily: FONT,
          fontSize: 28,
          fontWeight: 700,
          padding: "10px 22px",
          borderRadius: 999,
        }}
      >
        Open a title
      </div>
    </AbsoluteFill>
  );
};

const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const fade = (start: number) =>
    interpolate(frame, [start, start + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill
      style={{
        background: BG,
        fontFamily: FONT,
        color: INK,
        justifyContent: "center",
        padding: "0 140px",
      }}
    >
      <div style={{ opacity: fade(0), fontSize: 18, letterSpacing: 4, color: GOLD, fontWeight: 700 }}>
        METADATA ONLY
      </div>
      <div style={{ opacity: fade(8), fontSize: 64, fontWeight: 700, letterSpacing: -1, marginTop: 18, maxWidth: 1400 }}>
        We list the titles. We don’t host the videos.
      </div>
      <div style={{ opacity: fade(22), fontSize: 32, color: MUTED, marginTop: 28, maxWidth: 1200, lineHeight: 1.35 }}>
        Play only what you already have a right to watch. What actually opens depends on your debrid account.
      </div>
      <div style={{ opacity: fade(40), marginTop: 48, fontSize: 28, color: MUTED }}>
        Recommended service
      </div>
      <div style={{ opacity: fade(40), fontSize: 72, fontWeight: 700, color: GOLD, marginTop: 4 }}>PikPak</div>
    </AbsoluteFill>
  );
};

const PremiumPreview: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: BG }}>
      <Audio src={staticFile("rock.mp3")} volume={1} />
      <Series>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="jav-censored" name="JAV Censored" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={90} premountFor={fps}>
          <Detail />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="jav-uncensored" name="JAV Uncensored" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="western" name="Western" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="others" name="Others" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={48} premountFor={fps}>
          <Grid folder="hentai" name="Hentai" start={14} count={4} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="hongkong" name="HK Cat III" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="korea" name="Korea Cat III" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="japan" name="Japan Cat III" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="japan-photo" name="Japan Photo" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="france" name="France Cat III" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={50} premountFor={fps}>
          <Grid folder="cat3-others" name="Cat III Others" start={8} count={10} />
        </Series.Sequence>
        <Series.Sequence durationInFrames={210} premountFor={fps}>
          <Outro />
        </Series.Sequence>
      </Series>
    </AbsoluteFill>
  );
};

export const MyComposition: React.FC = () => {
  return (
    <Composition
      id="PremiumPreview"
      component={PremiumPreview}
      durationInFrames={848}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};
