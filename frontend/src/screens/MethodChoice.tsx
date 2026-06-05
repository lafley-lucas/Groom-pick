// Method choice (§9-A.1 step 1): 셀카 / 문진, presented as equals. Records entry_path.
import { useNavigate } from "react-router-dom";
import { postSession } from "../api";
import { copy } from "../copy";
import { Body, ChoiceCard, Head, Kicker, Screen } from "../ui";

export default function MethodChoice() {
  const nav = useNavigate();

  async function choose(path: "selfie" | "intake", to: string) {
    try {
      await postSession("unsure", path);
    } catch {
      /* best-effort */
    }
    nav(to);
  }

  return (
    <Screen>
      <Kicker>시작 방법</Kicker>
      <Head>{copy.method.head}</Head>
      <Body>{copy.method.sub}</Body>
      <ChoiceCard
        title={copy.method.selfieTitle}
        sub={copy.method.selfieSub}
        onClick={() => choose("selfie", "/capture")}
      />
      <ChoiceCard
        title={copy.method.intakeTitle}
        sub={copy.method.intakeSub}
        onClick={() => choose("intake", "/intake")}
      />
    </Screen>
  );
}
