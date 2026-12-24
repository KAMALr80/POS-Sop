"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, ImageUp, Loader2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/form";
import { ErrorState, TableSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QrCode, upiLink } from "@/components/upi-qr";
import { adminGet, adminPost, adminPut, type PlatformSettings, ring, unlockSound } from "@/lib/admin";
import { errorText } from "@/lib/api";
import { useIsClient } from "@/lib/client";

export default function SetupPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "settings"], queryFn: () => adminGet<PlatformSettings>("settings") });
  const [draft, setDraft] = useState<Partial<PlatformSettings>>({});
  const file = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: (b: Partial<PlatformSettings>) => adminPut<PlatformSettings>("settings", b),
    onSuccess: (s, b) => {
      qc.setQueryData(["admin", "settings"], s);
      void qc.invalidateQueries({ queryKey: ["admin", "overview"] });
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !(k in b))));
      toast.success("Saved");
    },
    onError: (e) => toast.error(errorText(e)),
  });
  if (q.isPending) return <TableSkeleton rows={5} cols={2} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const s = q.data;
  const field = (k: keyof PlatformSettings, label: string, more: Partial<React.ComponentProps<typeof TextField>> = {}) => (
    <TextField label={label} value={draft[k] ?? s[k]} onChange={(v) => setDraft((d) => ({ ...d, [k]: v }))} {...more} />
  );
  const submit = (keys: (keyof PlatformSettings)[]) => (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate(Object.fromEntries(keys.filter((k) => draft[k] !== undefined).map((k) => [k, draft[k]])));
  };
  const button = (keys: (keyof PlatformSettings)[]) => (
    <Button type="submit" className="self-start max-sm:w-full" disabled={save.isPending || !keys.some((k) => draft[k] !== undefined && draft[k] !== s[k])}>
      {save.isPending && <Loader2 className="animate-spin" />} Save
    </Button>
  );
  const UPI: (keyof PlatformSettings)[] = ["upi_id", "payee"];
  const CONTACT: (keyof PlatformSettings)[] = ["phone", "whatsapp", "push_url"];
  const RULES: (keyof PlatformSettings)[] = ["grace_days", "trial_days"];
  const BILL: (keyof PlatformSettings)[] = ["vendor_name", "vendor_gstin", "vendor_address", "gst_bp"];
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast.error("Choose a PNG, JPEG or WebP picture");
    try {
      save.mutate({ qr_image: await shrink(f) });
    } catch {
      toast.error("This picture could not be read");
    }
  };
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Where the money goes</CardTitle>
          <CardDescription>With a UPI ID the shop gets a QR with the exact amount filled in. A QR picture is used only when there is no UPI ID.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-[1fr_auto]">
          <form className="flex flex-col gap-4" onSubmit={submit(UPI)}>
            {field("upi_id", "UPI ID", { placeholder: "name@bank", inputMode: "email" })}
            {field("payee", "Name shown while paying", { maxLength: 50 })}
            {button(UPI)}
          </form>
          <div className="flex flex-col items-center gap-3 md:w-56">
            {s.upi_id ? (
              <>
                <QrCode text={upiLink(s.upi_id, s.payee || "Kirana POS", 100)} className="w-44 border" label="Test QR for ₹1" />
                <p className="text-muted-foreground text-center text-xs">Test: scan this and check that your name comes up (₹1).</p>
              </>
            ) : s.qr_image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.qr_image} alt="Your QR picture" className="w-44 rounded-lg border bg-white" />
            ) : (
              <p className="text-muted-foreground grid h-44 w-44 place-items-center rounded-lg border border-dashed p-4 text-center text-xs">No UPI ID and no QR yet</p>
            )}
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => file.current?.click()}>
                <ImageUp /> {s.qr_image ? "Change QR picture" : "Upload QR picture"}
              </Button>
              {s.qr_image && (
                <Button variant="outline" size="icon-sm" aria-label="Remove the QR picture" disabled={save.isPending} onClick={() => save.mutate({ qr_image: "" })}>
                  <Trash2 />
                </Button>
              )}
            </div>
            {s.qr_image && s.upi_id && <p className="text-muted-foreground text-center text-xs">Your QR picture is saved but not shown while a UPI ID is set.</p>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How you hear about a payment</CardTitle>
          <CardDescription>This page rings while it is open. The shop also gets buttons to call or message you.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={submit(CONTACT)}>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("phone", "Phone for the Call button", { inputMode: "tel" })}
              {field("whatsapp", "WhatsApp number", { inputMode: "tel" })}
            </div>
            {field("push_url", "Phone alert link (optional)", {
              placeholder: "https://ntfy.sh/a-long-secret-name",
              hint: "Install the free ntfy app, subscribe to a long secret name, and put its link here. Your phone then gets an alert even when this page is closed.",
            })}
            <div className="flex flex-wrap gap-2">
              {button(CONTACT)}
              <SoundTest />
              {s.push_url && <PushTest />}
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader>
            <CardTitle>Trial and grace</CardTitle>
            <CardDescription>After the grace days billing stops; the shop can still see its data, take a backup and renew.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={submit(RULES)}>
              <div className="grid grid-cols-2 gap-4">
                {field("trial_days", "Free trial days", { inputMode: "numeric", hint: "For a new shop" })}
                {field("grace_days", "Grace days after the end", { inputMode: "numeric" })}
              </div>
              {button(RULES)}
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>On your invoices</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={submit(BILL)}>
              <div className="grid gap-4 sm:grid-cols-2">
                {field("vendor_name", "Business name")}
                {field("vendor_gstin", "GSTIN (if you have one)", { maxLength: 15 })}
                {field("vendor_address", "Address", { className: "sm:col-span-2" })}
                <TextField
                  label="GST % included in plan prices"
                  inputMode="numeric"
                  value={String(Number(draft.gst_bp ?? s.gst_bp) / 100)}
                  onChange={(v) => setDraft((d) => ({ ...d, gst_bp: String((Number(v.replace(/\D/g, "")) || 0) * 100) }))}
                  hint="0 if you are not registered"
                />
              </div>
              {button(BILL)}
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** Large photos of a QR become a picture of at most 900 px, well inside the server's limit. */
async function shrink(f: File): Promise<string> {
  const img = await createImageBitmap(f);
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const g = c.getContext("2d");
  if (!g) throw new Error();
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.88);
}

function PushTest() {
  const m = useMutation({
    mutationFn: () => adminPost("settings/test-alert"),
    onSuccess: () => toast.success("Sent. Check your phone."),
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Button type="button" variant="outline" disabled={m.isPending} onClick={() => m.mutate()}>
      {m.isPending ? <Loader2 className="animate-spin" /> : <BellRing />} Test phone alert
    </Button>
  );
}

function SoundTest() {
  const client = useIsClient();
  const [asked, setAsked] = useState(false);
  // system notifications exist only on https or on the server computer itself (localhost)
  const can = client && "Notification" in window && window.isSecureContext && Notification.permission === "default" && !asked;
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        unlockSound();
        setTimeout(ring, 80);
        if (can) void Notification.requestPermission().then(() => setAsked(true));
      }}
    >
      <BellRing /> {can ? "Turn on alerts here" : "Test the bell"}
    </Button>
  );
}
