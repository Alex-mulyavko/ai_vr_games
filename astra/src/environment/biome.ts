export const polar =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("map") === "polar";
