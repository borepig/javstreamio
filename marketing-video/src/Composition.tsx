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
  const opacity = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: "clamp" });
  const price: React.CSSProperties = {
    fontSize: 92,
    fontWeight: 700,
    color: INK,
    letterSpacing: -2,
    margin: "8px 0",
  };
  return (
    <AbsoluteFill
      style={{
        background: BG,
        opacity,
        fontFamily: FONT,
        color: INK,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div style={{ fontSize: 18, letterSpacing: 4, color: GOLD, fontWeight: 700 }}>PREMIUM</div>
      <div style={{ display: "flex", gap: 140, marginTop: 28 }}>
        <div>
          <div style={{ color: MUTED, fontSize: 22 }}>Annual</div>
          <div style={price}>$10</div>
          <div style={{ fontSize: 28, color: GOLD }}>2 cups of coffee</div>
        </div>
        <div>
          <div style={{ color: MUTED, fontSize: 22 }}>Lifetime</div>
          <div style={{ fontSize: 32, color: MUTED, textDecoration: "line-through", marginBottom: -8 }}>$99</div>
          <div style={price}>$15</div>
          <div style={{ fontSize: 28, color: GOLD }}>Christmas special</div>
        </div>
      </div>
      <div style={{ marginTop: 48, color: MUTED, fontSize: 24 }}>Until 24 Dec</div>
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
        <Series.Sequence durationInFrames={140} premountFor={fps}>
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
      durationInFrames={778}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};
