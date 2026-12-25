import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Camera,
  CircleCheck,
  Globe,
  LogIn,
  LogOut,
  MapPin,
} from "lucide-react";
import { api, message } from "./api";
import type { Kind } from "./clock";

/* The page an employee's phone opens from a QR code (public/scan.html):
     #c=…  the changing code on the hotel screen: clock in or out
     #r=…  a one-time code that links this phone to an employee
   The code is after "#", so it never reaches server logs. */

type Place = { lat: number; lng: number; accuracy: number };
type Open = { name: string; ticket: string; next: Kind };
type Done = { name: string; kind: Kind; time: string; late: number | null };

/* Android browsers tell the model; iPhones only say "iPhone". */
async function deviceName() {
  const data = (navigator as any).userAgentData;
  try {
    const h = await data?.getHighEntropyValues([
      "model",
      "platform",
      "platformVersion",
    ]);
    if (h?.model)
      return `${h.model} · ${h.platform} ${h.platformVersion.split(".")[0]}`;
  } catch {
    /* use the browser's description */
  }
  const ua = navigator.userAgent;
  const ios = ua.match(/(iPhone|iPad).*? OS (\d+)/);
  if (ios) return `${ios[1]} · iOS ${ios[2]}`;
  return ua.match(/\(([^)]+)\)/)?.[1].slice(0, 100) ?? "?";
}

/* The photo as a small JPEG, so it sends quickly on mobile data. */
async function shrink(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 960 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.65);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const params = new URLSearchParams(location.hash.slice(1));
const code = params.get("c");
const link = params.get("r");
// Some phones reload the page after the camera closes: keep the ticket.
const KEY = "icon.scan";
const saved = (): Open | null =>
  JSON.parse(sessionStorage.getItem(KEY) ?? "null");

function Scan() {
  const [en, setEn] = useState(localStorage.lang === "en");
  const t = (km: string, english: string) => (en ? english : km);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState("");
  const [open, setOpen] = useState<Open | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [placeState, setPlaceState] = useState<"finding" | "found" | "failed">(
    "finding",
  );
  const [photo, setPhoto] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const started = useRef(false);

  function locate() {
    setPlaceState("finding");
    if (!navigator.geolocation) return setPlaceState("failed");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPlace({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy,
        });
        setPlaceState("found");
      },
      () => setPlaceState("failed"),
      { enableHighAccuracy: true, timeout: 25_000, maximumAge: 0 },
    );
  }
  useEffect(() => {
    if (started.current || link) return;
    started.current = true;
    const old = saved();
    if (!code) {
      if (old) {
        setOpen(old);
        locate();
      }
      return;
    }
    history.replaceState(null, "", location.pathname);
    api<Open>("POST", "/api/scan/open", { code })
      .then((r) => {
        sessionStorage.setItem(KEY, JSON.stringify(r));
        setOpen(r);
        locate();
      })
      .catch(setError);
  }, []);

  async function linkPhone() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ name: string }>("POST", "/api/scan/link", {
        token: link,
        device: await deviceName(),
      });
      history.replaceState(null, "", location.pathname);
      setLinked(r.name);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function clock(kind: Kind) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<Done>("POST", "/api/scan/clock", {
        ticket: open!.ticket,
        kind,
        photo: photo.split(",")[1],
        device: await deviceName(),
        ...place,
      });
      sessionStorage.removeItem(KEY);
      setDone(r);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const problem = error !== null && (
    <p className="scanError" role="alert">
      {message(error, t)}
    </p>
  );
  let view;
  if (done)
    view = (
      <div className="scanDone" role="status">
        <CircleCheck />
        <h1>
          {done.kind === "in"
            ? t("បានកត់ម៉ោងចូល", "Clocked in")
            : t("បានកត់ម៉ោងចេញ", "Clocked out")}
        </h1>
        <strong>{done.time}</strong>
        <p>{done.name}</p>
        {!!done.late && (
          <p className="scanError">
            {t(`យឺត ${done.late} នាទី`, `${done.late} minutes late`)}
          </p>
        )}
      </div>
    );
  else if (linked)
    view = (
      <div className="scanDone" role="status">
        <CircleCheck />
        <h1>{linked}</h1>
        <p>
          {t(
            "ទូរស័ព្ទនេះចុះឈ្មោះរួចហើយ។ រាល់ពេលចូល និងចេញ សូមស្កេន QR លើអេក្រង់សណ្ឋាគារ ដោយប្រើកាមេរ៉ាដដែលនេះ។",
            "This phone is linked. Each time you arrive or leave, scan the QR code on the hotel screen with this same camera.",
          )}
        </p>
      </div>
    );
  else if (link)
    view = (
      <>
        <h1>{t("ចុះឈ្មោះទូរស័ព្ទ", "Link this phone")}</h1>
        <p className="muted">
          {t(
            "ទូរស័ព្ទនេះនឹងប្រើសម្រាប់កត់ម៉ោងចូល/ចេញរបស់អ្នក។ រាល់ពេលស្កេន សណ្ឋាគារនឹងទទួលបានម៉ោង ទីតាំង រូបថតកន្លែងធ្វើការ IP និងម៉ូដែលទូរស័ព្ទ។",
            "This phone will record when you arrive and leave. Each scan sends the hotel the time, your location, a workplace photo, the IP address and the phone model.",
          )}
        </p>
        {problem}
        <button className="primary big" disabled={busy} onClick={linkPhone}>
          {t("យល់ព្រម និងចុះឈ្មោះ", "Agree and link")}
        </button>
      </>
    );
  else if (open)
    view = (
      <>
        <h1>{open.name}</h1>
        <div className={"scanStep " + placeState}>
          <MapPin />
          <span>
            {placeState === "found"
              ? t("បានទីតាំងហើយ", "Location found") +
                ` (±${Math.round(place!.accuracy)} m)`
              : placeState === "finding"
                ? t("កំពុងរកទីតាំង…", "Finding your location…")
                : t(
                    "រកទីតាំងមិនឃើញ។ សូមបើក Location ហើយចុចអនុញ្ញាត។",
                    "No location. Turn on Location and allow it.",
                  )}
          </span>
          {placeState !== "finding" && (
            <button className="ghost" onClick={locate}>
              {t("រកម្ដងទៀត", "Try again")}
            </button>
          )}
        </div>
        <label className={"scanPhoto" + (photo ? " taken" : "")}>
          {photo ? (
            <img src={photo} alt={t("រូបកន្លែងធ្វើការ", "Workplace photo")} />
          ) : (
            <>
              <Camera />
              {t("ថតរូបកន្លែងធ្វើការ", "Take a photo of your workplace")}
            </>
          )}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) shrink(file).then(setPhoto, setError);
            }}
          />
        </label>
        {problem}
        <div className="scanButtons">
          {(["in", "out"] as const).map((kind) => (
            <button
              key={kind}
              className={"big " + (open.next === kind ? "primary" : "ghost")}
              disabled={busy || !photo || !place}
              onClick={() => clock(kind)}
            >
              {kind === "in" ? <LogIn /> : <LogOut />}
              {kind === "in" ? t("ចូល", "In") : t("ចេញ", "Out")}
            </button>
          ))}
        </div>
      </>
    );
  else
    view = (
      <>
        <h1>{t("វត្តមានបុគ្គលិក", "Staff attendance")}</h1>
        {problem ||
          (code ? (
            <p className="muted">…</p>
          ) : (
            <p className="muted">
              {t(
                "សូមស្កេន QR លើអេក្រង់សណ្ឋាគារ ដោយប្រើកាមេរ៉ាទូរស័ព្ទ។",
                "Scan the QR code on the hotel screen with your phone camera.",
              )}
            </p>
          ))}
      </>
    );
  return (
    <div className="login scan">
      <button
        className="ghost lang"
        onClick={() => {
          localStorage.lang = en ? "km" : "en";
          setEn(!en);
        }}
      >
        <Globe />
        {t("English", "ខ្មែរ")}
      </button>
      <main className="loginCard scanCard">
        <img className="scanLogo" src="/images/logo.png" alt="ICON Hotel" />
        {view}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Scan />);
