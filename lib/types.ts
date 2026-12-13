export type User = {
  id: string;
  username: string;
  displayName: string;
};

export type Jaw = "upper" | "lower";

export type Child = {
  id: string;
  name: string;
  upperStartedOn: string | null;
  lowerStartedOn: string | null;
  nextVisitAt: string | null;
  intervalDays: number;
  upperStep: number;
  lowerStep: number;
  createdAt: string;
};

export type Adjustment = {
  id: string;
  childId: string;
  jaw: Jaw;
  occurredAt: string;
  notches: number;
  note: string | null;
  createdAt: string;
};

export type Photo = {
  id: string;
  status: "pending" | "ready";
  contentType: string | null;
  byteSize: number | null;
  createdAt: string;
};

export type Checkup = {
  id: string;
  childId: string;
  takenOn: string;
  note: string | null;
  createdAt: string;
  photos: Photo[];
};

export type Records = {
  child: Child;
  adjustments: Adjustment[];
  checkups: Checkup[];
};

export type WechatNotify = {
  enabled: boolean;
  hint: string | null;
};
