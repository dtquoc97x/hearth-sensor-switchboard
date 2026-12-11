import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ArrowLeft, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hub } from "@/hooks/use-device-hub";
import { getConn, login, normalizeUrl, register, setConn } from "@/lib/server-api";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Create account — Homebase" },
      {
        name: "description",
        content: "Create an account on your home server to manage your own devices.",
      },
    ],
  }),
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const [url, setUrl] = useState(getConn().url);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setMsg("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const base = normalizeUrl(url);
      setConn({ url: base });
      await register(base, username.trim(), email.trim(), password);
      await login(base, username.trim(), password);
      hub.clearRemoteData();
      navigate({ to: "/" });
    } catch (error) {
      setMsg(
        error instanceof TypeError
          ? "Can't reach the server. Check the address and that it allows this site (CORS)."
          : (error as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 px-4 py-6 md:py-10">
      <div>
        <Link
          to="/server"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Home server
        </Link>
        <h1 className="mt-2 text-4xl font-bold tracking-tight">Create account</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Accounts created here get the operator role and can manage their own devices.
        </p>
      </div>

      <form className="panel flex flex-col gap-4 p-6" onSubmit={submit}>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reg-url">Server address</Label>
          <Input
            id="reg-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://localhost:8001"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reg-user">Username</Label>
          <Input
            id="reg-user"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            minLength={3}
            required
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reg-email">Email</Label>
          <Input
            id="reg-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reg-pass">Password</Label>
          <Input
            id="reg-pass"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
        </div>
        <Button type="submit" disabled={busy || !url.trim() || !username || !email || !password}>
          <UserPlus /> Create account
        </Button>
        {msg && <p className="text-sm text-destructive">{msg}</p>}
      </form>
    </main>
  );
}
