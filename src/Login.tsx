import { useEffect, useState, type FormEvent } from "react";
import { Globe, LockKeyhole, ShieldCheck } from "lucide-react";
import { locale } from "./model";
import { MIN_PASSWORD, makeUser, normalise, verify, type User } from "./auth";

/* Sign-in screen. With no accounts yet, it creates the first administrator. */
export function Login({
  users,
  onLogin,
  onCreate,
}: {
  users: User[];
  onLogin: (user: User) => void;
  onCreate: (user: User) => void;
}) {
  const [en, setEnglish] = useState(localStorage.lang === "en");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState(0);
  const { t } = locale(en);
  const setup = users.length === 0;
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "km";
  }, [en]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    setError("");
    if (setup) {
      if (!f.name.trim() || !normalise(f.username))
        return setError(t("សូមបំពេញឈ្មោះ", "Enter a name and username"));
      if (f.password.length < MIN_PASSWORD)
        return setError(
          t(
            `ពាក្យសម្ងាត់ត្រូវមានយ៉ាងហោចណាស់ ${MIN_PASSWORD} តួ`,
            `Password must be at least ${MIN_PASSWORD} characters`,
          ),
        );
      if (f.password !== f.confirm)
        return setError(t("ពាក្យសម្ងាត់មិនដូចគ្នា", "Passwords do not match"));
      setBusy(true);
      onCreate(await makeUser({ ...f, role: "admin" } as never));
      return;
    }
    setBusy(true);
    // Slow down repeated guessing on a shared front-desk computer.
    if (failures >= 3)
      await new Promise((r) => setTimeout(r, 1000 * (failures - 2)));
    const user = users.find((u) => u.username === normalise(f.username));
    const ok = user ? await verify(user, f.password) : false;
    setBusy(false);
    if (!user || !ok) {
      setFailures(failures + 1);
      return setError(
        t("ឈ្មោះអ្នកប្រើ ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ", "Incorrect username or password"),
      );
    }
    if (!user.active)
      return setError(t("គណនីនេះត្រូវបានបិទ", "This account is disabled"));
    onLogin(user);
  }

  return (
    <div className="login">
      <button
        className="lang"
        onClick={() => {
          localStorage.lang = en ? "km" : "en";
          setEnglish(!en);
        }}
      >
        <Globe />
        {t("English", "ខ្មែរ")}
      </button>
      <form className="loginCard" onSubmit={submit}>
        <div className="brand flex">
          <svg
            viewBox="0 0 44 48"
            fill="none"
            stroke="#ac853e"
            strokeWidth="2.8"
            aria-hidden="true"
          >
            <path d="M3 42V14L22 3l19 11v28M10 42V18l12-7 12 7v24M17 42V22l5-3 5 3v20M0 43h44" />
          </svg>
          <div>
            ICON<small>HOTEL</small>
          </div>
        </div>
        <div className="loginTitle">
          <i>{setup ? <ShieldCheck /> : <LockKeyhole />}</i>
          <h1>
            {setup
              ? t("បង្កើតគណនីអ្នកគ្រប់គ្រង", "Create administrator account")
              : t("ចូលប្រើប្រាស់", "Sign in")}
          </h1>
          <p className="muted">
            {setup
              ? t(
                  "នេះជាការប្រើប្រាស់លើកដំបូង។ គណនីនេះអាចបន្ថែមបុគ្គលិកផ្សេងទៀតបាន។",
                  "First-time setup. This account can then add the other staff.",
                )
              : t("សូមចូលដោយប្រើគណនីរបស់អ្នក", "Use your staff account")}
          </p>
        </div>
        {setup && (
          <label>
            {t("ឈ្មោះពេញ", "Full name")}
            <input name="name" autoComplete="name" required />
          </label>
        )}
        <label>
          {t("ឈ្មោះអ្នកប្រើ", "Username")}
          <input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            autoFocus
          />
        </label>
        <label>
          {t("ពាក្យសម្ងាត់", "Password")}
          <input
            name="password"
            type="password"
            autoComplete={setup ? "new-password" : "current-password"}
            required
          />
        </label>
        {setup && (
          <label>
            {t("បញ្ជាក់ពាក្យសម្ងាត់", "Confirm password")}
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
            />
          </label>
        )}
        {error && (
          <p className="formError" role="alert">
            {error}
          </p>
        )}
        <button className="primary" type="submit" disabled={busy}>
          {setup ? t("បង្កើតគណនី", "Create account") : t("ចូល", "Sign in")}
        </button>
      </form>
    </div>
  );
}
