import mongoose from 'mongoose';
import Test from '../models/test.model';
import Project from '../models/project.model';
import User from '../models/user.model';
import Workspace from '../models/workspace.model';

async function migrateTestWorkspaces() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/shamp');
    console.log('Connected to MongoDB');

    // Ensure all models are registered
    console.log('Registering models...');
    
    // Find all tests without workspace field
    const testsWithoutWorkspace = await Test.find({
      $or: [
        { workspace: { $exists: false } },
        { workspace: null }
      ]
    });

    console.log(`Found ${testsWithoutWorkspace.length} tests without workspace field`);

    let updatedCount = 0;
    let errorCount = 0;

    for (const test of testsWithoutWorkspace) {
      try {
        // Get the project for this test
        const project = await Project.findById(test.project);
        
        if (!project) {
          console.log(`Test ${test._id} has no project - skipping`);
          errorCount++;
          continue;
        }

        if (!project.workspace) {
          console.log(`Test ${test._id} project ${project._id} has no workspace - skipping`);
          errorCount++;
          continue;
        }

        // Update test with project's workspace
        await Test.findByIdAndUpdate(test._id, {
          workspace: project.workspace
        });

        console.log(`Updated test ${test._id} (${test.name}) -> workspace ${project.workspace}`);
        updatedCount++;
      } catch (error) {
        console.error(`Error updating test ${test._id}:`, error);
        errorCount++;
      }
    }

    console.log(`\nMigration completed:`);
    console.log(`- Updated: ${updatedCount} tests`);
    console.log(`- Errors: ${errorCount} tests`);

  } catch (error) {
    console.error('Migration failed:', error);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
}

// Run migration if called directly
if (require.main === module) {
  migrateTestWorkspaces();
}

export default migrateTestWorkspaces; 