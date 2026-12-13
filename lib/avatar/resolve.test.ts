import { describe, expect, test } from "vitest";
import { resolveAvatar, uploadedAvatarUrl } from "./resolve";

describe("resolveAvatar", () => {
  const sso = "https://login.valor6800.com/media/avatars/ada.png";
  const key = "users/u1/avatar/3f2c";

  test("an uploaded picture wins over the SSO picture", () => {
    expect(resolveAvatar({ id: "u1", avatarKey: key, ssoImage: sso }))
      .toEqual({ src: "/api/user/avatar/u1?v=3f2c", source: "upload" });
  });

  test("the SSO picture shows when nothing was uploaded", () => {
    expect(resolveAvatar({ id: "u1", avatarKey: null, ssoImage: sso })).toEqual({ src: sso, source: "sso" });
  });

  test("initials show when there is no picture at all", () => {
    expect(resolveAvatar({ id: "u1", avatarKey: null, ssoImage: null })).toEqual({ src: null, source: "initials" });
  });

  test("the upload URL changes when the picture is replaced", () => {
    expect(uploadedAvatarUrl("u1", "users/u1/avatar/a")).not.toBe(uploadedAvatarUrl("u1", "users/u1/avatar/b"));
  });
});
