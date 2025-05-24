"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const user_controller_1 = require("../controllers/user.controller");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// Signup route
router.post("/create-account", user_controller_1.createUserAccount);
// TODO: Add authentication middleware
router.post("/login", user_controller_1.emailLogin);
router.post("/sync", user_controller_1.syncUser);
router.get("/", auth_1.requireAuth, user_controller_1.getUsers);
router.get("/me", auth_1.requireAuth, user_controller_1.getCurrentUser);
router.put("/:id", auth_1.requireAuth, user_controller_1.updateUser);
router.delete("/:id", auth_1.requireAuth, user_controller_1.deleteUser);
exports.default = router;
