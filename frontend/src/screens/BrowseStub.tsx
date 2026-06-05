// "골라서 볼래요" — v0 minimal stub (§9.3: v0 browse is face only). One face card that
// leads into the same capture flow; no dead end.
import { useNavigate } from "react-router-dom";
import { copy } from "../copy";
import { Body, ChoiceCard, Head, Kicker, Screen } from "../ui";

export default function BrowseStub() {
  const nav = useNavigate();
  return (
    <Screen>
      <Kicker>부위 선택</Kicker>
      <Head>{copy.browseStub.faceCard}</Head>
      <Body>{copy.browseStub.body}</Body>
      <ChoiceCard
        title={copy.browseStub.faceCard}
        emphasis
        onClick={() => nav("/capture")}
      />
    </Screen>
  );
}
