import { useState, useEffect, useCallback } from "react";
import { Link2, Unlink, Loader2 } from "lucide-react";
import { api } from "../../api/client";
import { useToast } from "../../context/ToastContext";
import type { AuthIdentity, OAuthProviderAvailability } from "../../types";
import { Card } from "../common/Card";
import { Button } from "../common/Button";
import { Badge } from "../common/Badge";

export function ConnectedAccountsCard() {
  const { showToast } = useToast();
  const [identities, setIdentities] = useState<AuthIdentity[]>([]);
  const [providers, setProviders] = useState<OAuthProviderAvailability>({
    googleEnabled: false,
    facebookEnabled: false,
  });
  const [loading, setLoading] = useState(true);
  const [busyProvider, setBusyProvider] = useState<"google" | "facebook" | null>(null);

  const loadIdentities = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAuthIdentities();
      setIdentities(res.identities || []);
      setProviders(res.providers || { googleEnabled: false, facebookEnabled: false });
    } catch {
      // Keep quiet if user session is in transition
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIdentities();
  }, [loadIdentities]);

  const handleConnect = (provider: "google" | "facebook") => {
    setBusyProvider(provider);
    window.location.href = api.getOAuthStartUrl(provider, { mode: "link" });
  };

  const handleDisconnect = async (provider: "google" | "facebook") => {
    setBusyProvider(provider);
    try {
      await api.unlinkAuthIdentity(provider);
      showToast(
        `${provider === "google" ? "Google" : "Facebook"} account disconnected.`,
        "success"
      );
      await loadIdentities();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not disconnect social account.",
        "error"
      );
    } finally {
      setBusyProvider(null);
    }
  };

  const googleIdentity = identities.find((i) => i.provider === "google");
  const facebookIdentity = identities.find((i) => i.provider === "facebook");

  return (
    <Card className="connected-accounts-card">
      <div className="section-header-row" style={{ marginBottom: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <Link2 size={17} />
            <span>Connected Accounts</span>
          </h3>
          <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "#64748B" }}>
            Link Google or Facebook for one-click sign-in while keeping your single EasyEvent account.
          </p>
        </div>
      </div>

      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#64748B", fontSize: "0.85rem" }}>
          <Loader2 size={15} className="spin" />
          <span>Loading connected accounts...</span>
        </div>
      ) : (
        <div className="connected-accounts-list">
          {/* Google Row */}
          <div className="connected-account-row">
            <div className="connected-account-info">
              <span className="social-logo-badge" aria-hidden="true">G</span>
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>Google</div>
                <div style={{ fontSize: "0.78rem", color: "#64748B" }}>
                  {googleIdentity
                    ? googleIdentity.providerEmail || googleIdentity.profileName || "Connected"
                    : providers.googleEnabled
                      ? "Not connected"
                      : "Configure GOOGLE_CLIENT_ID on backend to enable"}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {googleIdentity ? (
                <>
                  <Badge status="success" label="Connected" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={busyProvider === "google"}
                    icon={<Unlink size={13} />}
                    onClick={() => handleDisconnect("google")}
                  >
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!providers.googleEnabled}
                  loading={busyProvider === "google"}
                  onClick={() => handleConnect("google")}
                >
                  Connect Google
                </Button>
              )}
            </div>
          </div>

          {/* Facebook Row */}
          <div className="connected-account-row">
            <div className="connected-account-info">
              <span className="social-logo-badge social-fb" aria-hidden="true">f</span>
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>Facebook</div>
                <div style={{ fontSize: "0.78rem", color: "#64748B" }}>
                  {facebookIdentity
                    ? facebookIdentity.providerEmail || facebookIdentity.profileName || "Connected"
                    : providers.facebookEnabled
                      ? "Not connected"
                      : "Configure FACEBOOK_APP_ID on backend to enable"}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {facebookIdentity ? (
                <>
                  <Badge status="success" label="Connected" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={busyProvider === "facebook"}
                    icon={<Unlink size={13} />}
                    onClick={() => handleDisconnect("facebook")}
                  >
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!providers.facebookEnabled}
                  loading={busyProvider === "facebook"}
                  onClick={() => handleConnect("facebook")}
                >
                  Connect Facebook
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
