import simpleGit from 'simple-git';
import fs from 'fs';
import path from 'path';

const git = simpleGit();

async function ensureGitignore() {
    const gitignoreContent = `# Environment variables
.env
.env.local
.env.development.local
.env.test.local
.env.production.local

# Authentication tokens
.gh-auto-token

# Dependencies
node_modules/

# Logs
*.log
npm-debug.log*
yarn-debug.log*
yarn-error.log*

# Runtime data
pids
*.pid
*.seed
*.pid.lock

# Coverage directory used by tools like istanbul
coverage/

# Build outputs
dist/
build/

# OS generated files
.DS_Store
.DS_Store?
._*
.Spotlight-V100
.Trashes
ehthumbs.db
Thumbs.db

# IDE
.vscode/
.idea/
`;

    fs.writeFileSync('.gitignore', gitignoreContent);
    console.log('✅ Created comprehensive .gitignore');
}

async function completelyResetGitRepository() {
    console.log('🔄 Completely resetting Git repository...');

    try {
        // Step 1: Remove existing .git directory completely
        const gitDir = path.join(process.cwd(), '.git');
        if (fs.existsSync(gitDir)) {
            console.log('Removing existing .git directory...');
            fs.rmSync(gitDir, { recursive: true, force: true });
        }

        // Step 2: Initialize fresh repository
        console.log('Initializing fresh Git repository...');
        await git.init();
        await git.checkoutLocalBranch('main');

        // Step 3: Create proper .gitignore FIRST
        await ensureGitignore();

        // Step 4: Verify .env is not going to be added
        const envExists = fs.existsSync('.env');
        if (envExists) {
            console.log('⚠️  .env file exists - ensuring it\'s ignored');

            // Test if .env would be ignored
            try {
                const checkIgnored = await git.raw(['check-ignore', '.env']);
                console.log('✅ .env is properly ignored');
            } catch (err) {
                console.log('❌ .env is NOT being ignored! Adding to .gitignore...');
                fs.appendFileSync('.gitignore', '\n.env\n');
            }
        }

        // Step 5: Stage files (should exclude .env automatically)
        console.log('Staging files...');
        await git.add('.');

        // Step 6: Double-check what's staged
        const status = await git.status();
        console.log('📋 Files staged for commit:');
        status.staged.forEach(file => console.log(`  ✓ ${file}`));

        // Step 7: Verify no sensitive files are staged
        const sensitiveFiles = ['.env', '.gh-auto-token'];
        const stagedSensitiveFiles = status.staged.filter(file =>
            sensitiveFiles.some(sensitive => file.includes(sensitive))
        );

        if (stagedSensitiveFiles.length > 0) {
            console.log('❌ CRITICAL: Sensitive files found in staging:');
            stagedSensitiveFiles.forEach(file => console.log(`  🚨 ${file}`));
            throw new Error('Sensitive files detected in staging area. Aborting.');
        }

        // Step 8: Create initial commit
        console.log('Creating initial commit...');
        await git.commit('Initial commit - clean repository');

        // Step 9: Verify commit doesn't contain sensitive files
        const committedFiles = await git.raw(['ls-tree', '-r', '--name-only', 'HEAD']);
        const committedSensitive = committedFiles.split('\n').filter(file =>
            sensitiveFiles.some(sensitive => file.includes(sensitive))
        );

        if (committedSensitive.length > 0) {
            console.log('❌ CRITICAL: Sensitive files found in commit:');
            committedSensitive.forEach(file => console.log(`  🚨 ${file}`));
            throw new Error('Sensitive files committed. Repository reset required.');
        }

        console.log('✅ Fresh repository created successfully without sensitive files');
        return true;

    } catch (error) {
        console.error('❌ Repository reset failed:', error.message);
        return false;
    }
}

async function safePushToGitHub(repoUrl) {
    console.log('🚀 Safely pushing to GitHub...');

    try {
        // Add remote
        const remotes = await git.getRemotes(true);
        const originExists = remotes.find(r => r.name === 'origin');

        if (originExists) {
            await git.removeRemote('origin');
        }

        await git.addRemote('origin', repoUrl);

        // Final safety check before push
        const status = await git.status();
        const currentCommitFiles = await git.raw(['ls-tree', '-r', '--name-only', 'HEAD']);

        console.log('📋 Files in current commit:');
        currentCommitFiles.split('\n').filter(f => f.trim()).forEach(file => {
            console.log(`  📄 ${file}`);
        });

        // Absolute final check
        const sensitiveInCommit = currentCommitFiles.includes('.env') || currentCommitFiles.includes('.gh-auto-token');
        if (sensitiveInCommit) {
            throw new Error('🚨 ABORT: Sensitive files detected in commit. Manual cleanup required.');
        }

        // Push to GitHub
        console.log('Pushing to GitHub...');
        await git.push(['-u', 'origin', 'main']);

        console.log('✅ Successfully pushed clean repository to GitHub!');
        return true;

    } catch (error) {
        console.error('❌ Push failed:', error.message);
        return false;
    }
}

async function initialPush(repoUrl) {
    console.log('🔧 Starting safe repository initialization...');

    try {
        // Step 1: Completely reset Git repository
        const resetSuccess = await completelyResetGitRepository();
        if (!resetSuccess) {
            throw new Error('Failed to reset repository');
        }

        // Step 2: Safely push to GitHub
        const pushSuccess = await safePushToGitHub(repoUrl);
        if (!pushSuccess) {
            throw new Error('Failed to push to GitHub');
        }

        console.log('🎉 Repository successfully created and pushed without sensitive files!');

    } catch (error) {
        console.error('💥 Initial push failed:', error.message);
        console.log('\n🔧 Manual recovery steps:');
        console.log('1. Delete the local .git folder');
        console.log('2. Ensure .env is in .gitignore');
        console.log('3. Run: git init && git branch -M main');
        console.log('4. Run: git add . (verify .env is excluded)');
        console.log('5. Run: git commit -m "Clean initial commit"');
        console.log('6. Add remote and push');
        throw error;
    }
}

async function fetchAndPushChanges(commitMessage) {
    console.log('📤 Pushing changes safely...');

    try {
        await git.fetch();

        // Ensure .env is still ignored
        const status = await git.status();
        await git.add('.');

        // Safety check before commit
        const newStatus = await git.status();
        const sensitiveFiles = ['.env', '.gh-auto-token'];
        const stagedSensitiveFiles = newStatus.staged.filter(file =>
            sensitiveFiles.some(sensitive => file.includes(sensitive))
        );

        if (stagedSensitiveFiles.length > 0) {
            console.log('❌ Sensitive files detected in staging. Removing...');
            for (const file of stagedSensitiveFiles) {
                await git.reset([file]);
            }
        }

        console.log('Committing changes...');
        await git.commit(commitMessage).catch(() => {
            console.log('No new changes to commit.');
        });

        console.log('Pushing to GitHub...');
        await git.push();
        console.log('✅ Changes successfully pushed!');

    } catch (error) {
        console.error('❌ Push failed:', error.message);
        throw error;
    }
}

export { initialPush, fetchAndPushChanges };