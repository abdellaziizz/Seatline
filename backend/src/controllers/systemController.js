import systemService from "../service/systemService.js";

// GET /api/system/summary (public). Live numbers: never cached anywhere.
const getSummary = async (_req, res) => {
  const data = await systemService.getSummary();
  res.set("Cache-Control", "no-store");
  return res.status(200).json({ status: "success", data });
};

export default { getSummary };
