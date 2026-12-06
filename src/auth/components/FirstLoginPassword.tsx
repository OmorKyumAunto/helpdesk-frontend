import { CheckCircleFilled, LockOutlined, MailOutlined, MinusCircleOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Modal } from "antd";
import { useEffect, useState } from "react";
import { useFirstLoginCompleteMutation, useFirstLoginSendOtpMutation } from "../../app/api/api";

export type FirstLoginSetup = { setupToken: string; employeeId: string; email: string; hasEmail: boolean; codeRequired: boolean };

/**
 * First sign-in with the default password (the employee ID): set your own password, confirmed with a
 * 6-digit code e-mailed to you. An account with no e-mail has nowhere to receive a code, so it only
 * chooses the password (codeRequired false). On success the person is signed in (the login mutation's flow).
 */
export const FirstLoginPassword = ({ setup, onClose }: { setup: FirstLoginSetup | null; onClose: () => void }) => {
  const [sendOtp, { isLoading: sending }] = useFirstLoginSendOtpMutation();
  const [complete, { isLoading: saving }] = useFirstLoginCompleteMutation();
  const [codeSent, setCodeSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  // a fresh dialog for each sign-in attempt
  useEffect(() => {
    setCodeSent(false);
    setOtp("");
    setPassword("");
    setConfirm("");
    setError(null);
    setResendIn(0);
  }, [setup?.setupToken]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  if (!setup) return null;

  const longEnough = password.length >= 8;
  const mixed = /[A-Za-z]/.test(password) && /[0-9]/.test(password);
  const notId = password.length > 0 && password.trim().toLowerCase() !== setup.employeeId.trim().toLowerCase();
  const matches = confirm.length > 0 && confirm === password;
  const noCode = !setup.codeRequired; // no e-mail on the account: nothing to send a code to
  const ready = (noCode || otp.trim().length === 6) && longEnough && mixed && notId && matches;

  const errorText = (e: any, fallback: string) => (e?.data?.message as string) || fallback;

  const send = async () => {
    setError(null);
    try {
      await sendOtp({ setup_token: setup.setupToken }).unwrap();
      setCodeSent(true);
      setResendIn(45);
    } catch (e) {
      setError(errorText(e, "We couldn't send the code. Please try again."));
    }
  };

  const save = async () => {
    if (!ready) return;
    setError(null);
    try {
      await complete({ setup_token: setup.setupToken, ...(noCode ? {} : { otp: otp.trim() }), new_password: password }).unwrap();
      onClose(); // signed in: the app moves on to the dashboard
    } catch (e) {
      setError(errorText(e, "Something went wrong. Please try again."));
    }
  };

  const rule = (text: string, ok: boolean) => (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: ok ? "#15131F" : "#6F6B80", margin: "4px 0" }}>
      {ok ? <CheckCircleFilled style={{ color: "#16A34A" }} /> : <MinusCircleOutlined style={{ color: "#C9C6D6" }} />}
      {text}
    </div>
  );

  const passwordFields = (
    <>
      <Input.Password value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password" size="large" autoComplete="new-password" style={{ borderRadius: 14 }} />
      <Input.Password
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        onPressEnter={save}
        placeholder="Confirm new password"
        size="large"
        autoComplete="new-password"
        style={{ borderRadius: 14, marginTop: 10 }}
      />
      <div style={{ margin: "10px 0 14px" }}>
        {rule("At least 8 characters", longEnough)}
        {rule("Letters and numbers", mixed)}
        {rule("Not your employee ID", notId)}
        {rule("Both passwords match", matches)}
      </div>
      <Button type="primary" block size="large" disabled={!ready} loading={saving} onClick={save} style={{ borderRadius: 999, background: ready ? "#2563EB" : undefined }}>
        Set password &amp; sign in
      </Button>
    </>
  );

  return (
    <Modal open centered onCancel={onClose} footer={null} width={440} destroyOnClose maskClosable={false} title={null}>
      <div style={{ textAlign: "center", marginBottom: 12 }}>
        <div style={{ width: 56, height: 56, borderRadius: 18, background: "#D7EEE6", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
          <SafetyCertificateOutlined style={{ fontSize: 26, color: "#256E5A" }} />
        </div>
        <h3 style={{ margin: "12px 0 4px", fontSize: 20, fontWeight: 600 }}>Set your password</h3>
        <div style={{ color: "#6F6B80", fontSize: 14 }}>
          This is your first sign-in. Choose your own password to keep your chats, tickets and calls private.
        </div>
      </div>

      {noCode ? (
        <>
          <div style={{ fontWeight: 600, margin: "8px 0 6px" }}>
            <LockOutlined /> New password
          </div>
          <div style={{ color: "#6F6B80", fontSize: 13, marginBottom: 10 }}>
            Keep it safe. Your account has no e-mail, so if you forget this password, only IT support can reset it.
          </div>
          {passwordFields}
        </>
      ) : !setup.hasEmail ? (
        <Alert type="warning" showIcon message="There's no valid e-mail on your account, so we can't send a code. Please contact IT support to set your password." />
      ) : (
        <>
          <div style={{ fontWeight: 600, margin: "8px 0 6px" }}>
            <MailOutlined /> 1. Verify it's you
          </div>
          <div style={{ color: "#26233A", fontSize: 14, marginBottom: 8 }}>
            {codeSent ? `Enter the 6-digit code we sent to ${setup.email}.` : `We'll e-mail a 6-digit code to ${setup.email}.`}
          </div>
          {!codeSent ? (
            <Button type="primary" block size="large" loading={sending} onClick={send} style={{ borderRadius: 999, background: "#2563EB" }}>
              Send code
            </Button>
          ) : (
            <>
              <Input
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit code"
                inputMode="numeric"
                autoComplete="one-time-code"
                size="large"
                style={{ textAlign: "center", letterSpacing: 8, fontSize: 20, borderRadius: 14 }}
              />
              <div style={{ textAlign: "right", marginTop: 4 }}>
                <Button type="link" size="small" disabled={resendIn > 0 || sending} onClick={send}>
                  {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
                </Button>
              </div>

              <div style={{ fontWeight: 600, margin: "10px 0 6px" }}>
                <LockOutlined /> 2. New password
              </div>
              {passwordFields}
            </>
          )}
        </>
      )}
      {error && <Alert style={{ marginTop: 12 }} type="error" showIcon message={error} />}
    </Modal>
  );
};

export default FirstLoginPassword;
