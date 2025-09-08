#!/usr/bin/env node

import { program } from 'commander';
import { Octokit } from 'octokit';
import { authenticateUserWithGitHub } from './auth/github-auth.js';
import { initialPush, fetchAndPushChanges } from './git-actions/git-commander.js';
import fs from 'fs';
import path from 'path';
import os from 'os';

program.version('1.0.0').description('A CLI tool for GitHub automation.');

// Helper function to get user info
function getUserInfo() {
    const userInfoPath = path.join(os.homedir(), '.gh-auto', 'user.json');
    if (fs.existsSync(userInfoPath)) {
        try {
            return JSON.parse(fs.readFileSync(userInfoPath, 'utf8'));
        } catch (error) {
            return null;
        }
    }
    return null;
}

// Show welcome message
console.log("🚀 gh-auto CLI started");

// Add auth status check
const userInfo = getUserInfo();
if (userInfo) {
    console.log(`👤 Authenticated as: ${userInfo.name} (@${userInfo.username})`);
} else {
    console.log("💡 First time? You'll be prompted to authenticate with GitHub");
}

program
    .command('create <repo-name>')
    .description('Creates a new GitHub repository and pushes the current directory.')
    .option('-p, --private', 'Create a private repository')
    .option('-d, --description <desc>', 'Repository description')
    .action(async (repoName, options) => {
        await (async () => {
            try {
                console.log(`\n📁 Creating repository: ${repoName}`);

                const accessToken = await authenticateUserWithGitHub();

                if (typeof accessToken === 'string') {
                    console.log("🔑 Authentication verified");
                } else {
                    throw new Error("Authentication failed: Access token is not a string.");
                }

                const octokit = new Octokit({ auth: accessToken });

                // Get current user info for better messaging
                const currentUser = getUserInfo();
                const repoDescription = options.description ||
                    `Repository created with gh-auto CLI${currentUser ? ` by ${currentUser.name}` : ''}`;

                console.log(`Creating GitHub repository: ${repoName}...`);
                const { data } = await octokit.rest.repos.createForAuthenticatedUser({
                    name: repoName,
                    description: repoDescription,
                    private: options.private || false,
                });

                console.log(`✅ Repository created successfully!`);
                console.log(`🌐 URL: ${data.html_url}`);
                console.log(`🔗 Clone URL: ${data.clone_url}`);

                if (currentUser) {
                    console.log(`👤 Owner: ${currentUser.name} (@${currentUser.username})`);
                }

                await initialPush(data.clone_url);
                console.log('\n🎉 Automation complete! Your project is now on GitHub.');
                console.log(`💡 Share your repository: ${data.html_url}`);

            } catch (error) {
                console.error('\n❌ An unexpected error occurred:', error.message);

                if (error.message.includes('name already exists')) {
                    console.log('💡 Try a different repository name or delete the existing one on GitHub');
                } else if (error.message.includes('authentication')) {
                    console.log('💡 Authentication issue. Your saved token might be expired.');
                    console.log('   Delete ~/.gh-auto/token and try again');
                }
            }
        })();
    });

program
    .command('push [commit-message]')
    .description('Pushes recent changes to the linked GitHub repository.')
    .action(async (commitMessage) => {
        try {
            const currentUser = getUserInfo();
            if (currentUser) {
                console.log(`👤 Pushing as: ${currentUser.name} (@${currentUser.username})`);
            }

            const defaultMessage = `Automatic commit on ${new Date().toLocaleString()}`;
            const message = commitMessage || defaultMessage;

            console.log(`📝 Commit message: "${message}"`);
            await fetchAndPushChanges(message);
            console.log('✅ Changes pushed successfully!');

        } catch (error) {
            console.error('\n❌ Failed to push changes:', error.message);

            if (error.message.includes('authentication') || error.message.includes('permission')) {
                console.log('💡 Check if you have push access to this repository');
                console.log('💡 Your authentication might be expired - delete ~/.gh-auto/token to re-authenticate');
            } else if (error.message.includes('nothing to commit')) {
                console.log('💡 No changes detected to push');
            }
        }
    });

// Add a status command
program
    .command('whoami')
    .description('Show current authenticated user')
    .action(() => {
        const userInfo = getUserInfo();
        if (userInfo) {
            console.log('✅ Authenticated User:');
            console.log(`   Name: ${userInfo.name}`);
            console.log(`   Username: @${userInfo.username}`);
            console.log(`   Email: ${userInfo.email || 'Not provided'}`);
            console.log(`   Last authenticated: ${new Date(userInfo.lastAuth).toLocaleDateString()}`);
        } else {
            console.log('❌ Not authenticated');
            console.log('💡 Run any command to authenticate automatically');
        }
    });

// Add a logout command
program
    .command('logout')
    .description('Clear stored authentication')
    .action(() => {
        const tokenPath = path.join(os.homedir(), '.gh-auto', 'token');
        const userPath = path.join(os.homedir(), '.gh-auto', 'user.json');

        let cleared = false;

        if (fs.existsSync(tokenPath)) {
            fs.unlinkSync(tokenPath);
            console.log('🗑️  Removed authentication token');
            cleared = true;
        }

        if (fs.existsSync(userPath)) {
            fs.unlinkSync(userPath);
            console.log('🗑️  Removed user information');
            cleared = true;
        }

        if (cleared) {
            console.log('✅ Logged out successfully');
        } else {
            console.log('💡 No authentication found to clear');
        }
    });

program.parse(process.argv);