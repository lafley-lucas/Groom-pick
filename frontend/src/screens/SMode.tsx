// S-Mode entry (§9.3): "아무것도 모르겠어요" (default, emphasized) vs "골라서 볼래요".
import { useNavigate } from "react-router-dom";
import { postSession } from "../api";
import { copy } from "../copy";
import { Body, ChoiceCard, Head, Kicker, Screen } from "../ui";

export default function SMode() {
  const nav = useNavigate();

  async function choose(mode: "unsure" | "browse", to: string) {
    // Record entry_mode; failure is non-blocking (onboarding must not dead-end).
    try {
      await postSession(mode);
    } catch {
      /* best-effort; the choice still proceeds */
    }
    nav(to);
  }

  return (
    <Screen>
      <Kicker>NewLook</Kicker>
      <Head>{copy.sMode.head}</Head>
      <Body>{copy.sMode.reassure}</Body>
      <ChoiceCard
        title={copy.sMode.unsureButton}
        sub={copy.sMode.unsureSub}
        emphasis
        onClick={() => choose("unsure", "/method")}
      />
      <ChoiceCard
        title={copy.sMode.browseButton}
        sub={copy.sMode.browseSub}
        onClick={() => choose("browse", "/browse")}
      />
    </Screen>
  );
}
