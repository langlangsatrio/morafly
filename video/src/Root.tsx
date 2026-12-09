import { Composition } from "remotion";
import { Launch, TOTAL } from "./Launch";
import { Opener, OPENER_FRAMES } from "./opener";
import { Teaser, TEASER_FRAMES } from "./teaser";
import { TeaserV4, V4_FRAMES } from "./v4";
import { Sharp, SHARP_FRAMES } from "./sharp";

export const Root = () => (
  <>
    <Composition id="Launch" component={Launch} durationInFrames={TOTAL} fps={30} width={1920} height={1080} />
    <Composition id="Sharp" component={Sharp} durationInFrames={SHARP_FRAMES} fps={30} width={1920} height={1080} />
    <Composition id="TeaserV4" component={TeaserV4} durationInFrames={V4_FRAMES} fps={30} width={1920} height={1080} />
    <Composition id="Teaser" component={Teaser} durationInFrames={TEASER_FRAMES} fps={30} width={1920} height={1080} />
    <Composition id="Opener" component={Opener} durationInFrames={OPENER_FRAMES} fps={30} width={1920} height={1080} />
  </>
);
