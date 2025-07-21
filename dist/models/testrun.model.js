"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const TestRunSchema = new mongoose_1.Schema({
    test: { type: mongoose_1.Schema.Types.ObjectId, ref: "Test", required: true },
    persona: { type: mongoose_1.Schema.Types.ObjectId, ref: "Persona" },
    status: { type: String, enum: ["pending", "running", "paused", "succeeded", "failed", "cancelled"], required: true },
    artifacts: [{ type: mongoose_1.Schema.Types.ObjectId, ref: "Artifact" }],
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date },
    error: { type: String },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: "User", required: true },
    agentState: { type: mongoose_1.Schema.Types.Mixed },
    storageState: { type: mongoose_1.Schema.Types.Mixed },
    scheduledFor: { type: Date },
    parentScheduleId: { type: mongoose_1.Schema.Types.ObjectId, ref: "TestSchedule" },
    analysis: { type: mongoose_1.Schema.Types.Mixed },
    // Browser Use integration fields
    browserUseTaskId: { type: String },
    browserUseLiveUrl: { type: String },
    browserUseOutput: { type: String },
    browserUseSteps: { type: [mongoose_1.Schema.Types.Mixed] },
    browserUseBrowserData: { type: mongoose_1.Schema.Types.Mixed },
    browserUseStatus: { type: String, enum: ["running", "paused", "finished", "stopped"] },
    browserUseCreatedAt: { type: Date },
    browserUseFinishedAt: { type: Date },
    stepsWithScreenshots: { type: [mongoose_1.Schema.Types.Mixed] },
    trashed: { type: Boolean, default: false },
    workspace: { type: mongoose_1.Schema.Types.ObjectId, ref: "Workspace", required: true },
}, { timestamps: true });
// Indexes for optimized count queries
TestRunSchema.index({ test: 1, status: 1, trashed: 1 }); // Compound index for count queries
TestRunSchema.index({ status: 1, trashed: 1 }); // For general status filtering
TestRunSchema.index({ test: 1, trashed: 1 }); // For test-specific queries
TestRunSchema.index({ trashed: 1 }); // For trash filtering
TestRunSchema.index({ workspace: 1, trashed: 1 }); // Workspace filtering
exports.default = mongoose_1.default.model("TestRun", TestRunSchema);
