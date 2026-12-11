export type User = {
  id: string;
  displayName: string;
  avatarFileID: string | null;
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
  role: "owner" | "member";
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
  fileID: string;
  contentType: string;
  byteSize: number;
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

export type Invite = {
  code: string;
  createdAt: string;
};
