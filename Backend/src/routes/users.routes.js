import { Router } from 'express';
import { 
  login, 
  register, 
  logout,
  addToHistory,
  getUserHistory
} from '../controllers/user.controller.js';

const router = Router();

// ================= AUTH =================
router.route("/login").post(login);
router.route("/register").post(register);
router.route("/logout").post(logout);

// ================= HISTORY =================
router.route("/add_to_activity").post(addToHistory);     // ✅ FIXED
router.route("/get_all_activity").get(getUserHistory);   // ✅ FIXED

export default router;