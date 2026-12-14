import request from "supertest";
import app from "../../src/app.js";
const api = () => request(app);
export default api;
