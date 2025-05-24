"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncUser = exports.emailLogin = exports.getCurrentUser = exports.deleteUser = exports.updateUser = exports.getUsers = exports.createUserAccount = void 0;
const user_model_1 = __importDefault(require("../models/user.model"));
const betterAuth_service_1 = require("../services/betterAuth.service");
const validation_1 = require("../utils/validation");
const node_1 = require("better-auth/node");
const createUserAccount = async (req, res) => {
    try {
        let { firstName, lastName, email, password, profilePicture } = req.body;
        // Input validation
        if (!firstName || !lastName || !email || !password) {
            return res.status(400).json({ error: "firstName, lastName, email, and password are required." });
        }
        // Password validation
        if (!(0, validation_1.validatePassword)(password)) {
            return res.status(400).json({
                error: "Password must be at least 8 characters and include lowercase, uppercase, number, and special character."
            });
        }
        // Capitalize first and last names
        firstName = (0, validation_1.capitalizeName)(firstName);
        lastName = (0, validation_1.capitalizeName)(lastName);
        // Check if user already exists
        const existingUser = await user_model_1.default.findOne({ email });
        if (existingUser) {
            return res.status(409).json({ error: "An account with this email already exists." });
        }
        // Ensure provider is set to 'email'
        const result = await betterAuth_service_1.betterAuthService.emailSignup({ firstName, lastName, email, password, profilePicture, provider: 'email' });
        if (result.error) {
            const status = Number(result.error.status);
            return res.status(Number.isNaN(status) ? 400 : status).json({ error: result.error.message });
        }
        return res.status(201).json(result);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.createUserAccount = createUserAccount;
const getUsers = async (req, res) => {
    try {
        if (!req.user)
            return res.status(401).json({ error: "Not authenticated" });
        // Fetch the user from DB to check role
        const currentUser = await user_model_1.default.findById(req.user._id);
        if (!currentUser || currentUser.role !== "admin") {
            return res.status(403).json({ error: "Forbidden: Admins only." });
        }
        const users = await user_model_1.default.find();
        res.json(users);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.getUsers = getUsers;
const updateUser = async (req, res) => {
    try {
        const user = await user_model_1.default.findByIdAndUpdate(req.params.id, req.body, { new: true });
        if (!user)
            return res.status(404).json({ error: "User not found" });
        res.json(user);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
};
exports.updateUser = updateUser;
const deleteUser = async (req, res) => {
    try {
        const user = await user_model_1.default.findByIdAndDelete(req.params.id);
        if (!user)
            return res.status(404).json({ error: "User not found" });
        res.json({ message: "User deleted" });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.deleteUser = deleteUser;
const getCurrentUser = async (req, res) => {
    try {
        if (!req.user)
            return res.status(401).json({ error: "Not authenticated" });
        const user = await user_model_1.default.findById(req.user._id);
        if (!user)
            return res.status(404).json({ error: "User not found" });
        const userObj = user.toObject();
        delete userObj.password;
        res.json(userObj);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.getCurrentUser = getCurrentUser;
const emailLogin = async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: "Email and password are required." });
    }
    const result = await betterAuth_service_1.betterAuthService.emailLogin({ email, password });
    if (result.error) {
        return res.status(400).json({ error: result.error.message });
    }
    // Set the token in a custom header
    res.setHeader("set-auth-token", result.token);
    return res.status(200).json(result);
};
exports.emailLogin = emailLogin;
const syncUser = async (req, res) => {
    try {
        const headers = (0, node_1.fromNodeHeaders)(req.headers);
        const userInfo = await betterAuth_service_1.betterAuthService.getSession(headers);
        if (!userInfo) {
            return res.status(401).json({ error: "Invalid or expired token" });
        }
        // Upsert user in MongoDB
        const user = await user_model_1.default.findOneAndUpdate({ email: userInfo.email }, {
            email: userInfo.email,
            firstName: userInfo.name?.split(" ")[0] || "",
            lastName: userInfo.name?.split(" ")[1] || "",
            profilePicture: userInfo.image,
            provider: "google",
            role: "admin", // or logic to determine role
        }, { upsert: true, new: true });
        res.json({ user });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.syncUser = syncUser;
