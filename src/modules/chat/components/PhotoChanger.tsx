import React, { useRef, useState } from "react";
import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import notification from "../../../common/utils/Notification";
import PhotoCropModal from "./PhotoCropModal";
import "./photoChanger.css";

/* An avatar that can be changed: a small camera on its edge opens "Upload photo" / "Remove photo";
   an uploaded picture is moved and zoomed in PhotoCropModal first. Used for my profile photo and for a
   group's photo (group admins). */

const MAX_PICK_BYTES = 20 * 1024 * 1024; // the picture picked (it is made small before uploading)

type Props = {
  /** "Profile photo", "Group photo" */
  title: string;
  /** the label of the camera button, for screen readers ("Change profile photo") */
  label: string;
  hasPhoto: boolean;
  upload: (jpeg: Blob) => Promise<unknown>;
  remove: () => Promise<unknown>;
  /** the avatar */
  children: React.ReactNode;
  /** the camera's size (the avatar decides how big it should be) */
  badgeSize?: number;
};

const errorText = (error: unknown, fallback: string) => {
  const e = error as { data?: { message?: string }; status?: number | string };
  if (e?.status === "FETCH_ERROR") return "You're offline. Try again when you're connected.";
  return e?.data?.message || fallback;
};

const PhotoChanger: React.FC<Props> = ({ title, label, hasPhoto, upload, remove, children, badgeSize = 30 }) => {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const pick = (f?: File | null) => {
    if (input.current) input.current.value = ""; // the same file can be picked again
    if (!f) return;
    if (!f.type.startsWith("image/")) return notification("error", "Choose a picture (JPG or PNG).");
    if (f.size > MAX_PICK_BYTES) return notification("error", "That picture is too large. Choose one under 20 MB.");
    setFile(f);
  };

  const save = async (jpeg: Blob) => {
    setSaving(true);
    try {
      await upload(jpeg);
      setFile(null);
      notification("success", "Photo updated");
    } catch (error) {
      notification("error", errorText(error, "The photo couldn't be saved. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const drop = async () => {
    try {
      await remove();
      notification("success", "Photo removed");
    } catch (error) {
      notification("error", errorText(error, "The photo couldn't be removed. Try again."));
    }
  };

  const items: MenuProps["items"] = [
    { key: "upload", icon: <ImagePlus size={15} />, label: hasPhoto ? "Upload a new photo" : "Upload photo" },
    ...(hasPhoto ? [{ key: "remove", icon: <Trash2 size={15} />, label: "Remove photo", danger: true }] : []),
  ];

  return (
    <span className="phx">
      {children}
      <Dropdown
        trigger={["click"]}
        placement="bottomLeft"
        menu={{
          items,
          onClick: ({ key }) => (key === "upload" ? input.current?.click() : drop()),
        }}
      >
        <button type="button" className="phx-badge" style={{ width: badgeSize, height: badgeSize }} aria-label={label} title={title}>
          <Camera size={Math.round(badgeSize * 0.5)} strokeWidth={2.2} />
        </button>
      </Dropdown>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        // inside an AntD <Form> (Update Employee), ".ant-form input[type=file]" would show it again
        style={{ display: "none" }}
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <PhotoCropModal file={file} title={title} saving={saving} onCancel={() => !saving && setFile(null)} onDone={save} />
    </span>
  );
};

export default PhotoChanger;
