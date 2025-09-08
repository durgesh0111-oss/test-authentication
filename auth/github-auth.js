import 'dotenv/config';
import open from 'open';
import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import os from 'os';

// Use GitHub CLI's public client ID (no need for users to create their own app)
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || 'Iv1.b507a08c87ecfe98';

// Store token in user's home directory instead of project directory
const getTokenPath = () => {
    const homeDir = os.homedir();
    const configDir = path.join(homeDir, '.gh-auto');

    // Create config directory if it doesn't exist
    if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir, { recursive: true });
    }

    return path.join(configDir, 'token');
};

// Store user info for better UX
const getUserInfoPath = () => {
    const homeDir = os.homedir();
    const configDir = path.join(homeDir, '.gh-auto');
    return path.join(configDir, 'user.json');
};

// Get user info from GitHub
async function fetchUserInfo(token) {
    try {
        const response = await fetch('https://api.github.com/user', {
            headers: {
                'Authorization': `token ${token}`,
                'User-Agent': 'gh-auto-cli'
            }
        });

        if (response.ok) {
            const user = await response.json();
            // Save user info
            const userInfo = {
                username: user.login,
                name: user.name || user.login,
                email: user.email,
                lastAuth: new Date().toISOString()
            };

            fs.writeFileSync(getUserInfoPath(), JSON.stringify(userInfo, null, 2));
            return userInfo;
        }
    } catch (error) {
        console.log('Note: Could not fetch user info');
    }
    return null;
}

// Load saved user info
function loadUserInfo() {
    const userInfoPath = getUserInfoPath();
    if (fs.existsSync(userInfoPath)) {
        try {
            return JSON.parse(fs.readFileSync(userInfoPath, 'utf8'));
        } catch (error) {
            return null;
        }
    }
    return null;
}

async function authenticateUserWithGitHub() {
    const TOKEN_PATH = getTokenPath();

    // ✅ First try: check .env (for development/testing)
    if (process.env.GITHUB_TOKEN) {
        console.log('✅ Using GitHub token from .env');
        const userInfo = await fetchUserInfo(process.env.GITHUB_TOKEN.trim());
        if (userInfo) {
            console.log(`👋 Hello, ${userInfo.name}! (Development mode)`);
        }
        return process.env.GITHUB_TOKEN.trim();
    }

    // ✅ Second try: check saved token in user's home directory
    if (fs.existsSync(TOKEN_PATH)) {
        const savedToken = fs.readFileSync(TOKEN_PATH, 'utf8').trim();
        if (savedToken) {
            // Verify token is still valid
            const userInfo = await fetchUserInfo(savedToken);
            if (userInfo) {
                console.log('✅ Using saved GitHub token');
                console.log(`👋 Welcome back, ${userInfo.name}!`);
                return savedToken;
            } else {
                console.log('⚠️  Saved token is invalid, re-authenticating...');
                fs.unlinkSync(TOKEN_PATH);
            }
        }
    }

    // ✅ New user: start device flow
    const userInfo = loadUserInfo();
    if (!userInfo) {
        console.log('🎉 Welcome to gh-auto CLI!');
        console.log('Let\'s get you authenticated with GitHub...\n');
    } else {
        console.log(`🔄 Re-authenticating ${userInfo.name}...`);
    }

    console.log('Initiating GitHub authentication...');

    try {
        const response = await fetch('https://github.com/login/device/code', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'User-Agent': 'gh-auto-cli'
            },
            body: JSON.stringify({ client_id: GITHUB_CLIENT_ID, scope: 'repo user:email' }),
        });

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.error_description || `HTTP Error: ${response.status}`);
        }

        const data = await response.json();
        const { user_code, verification_uri, device_code, interval } = data;

        console.log(`\n🔑 Your verification code: ${user_code}`);
        console.log(`🌐 Please visit: ${verification_uri}`);
        console.log('⏳ Opening browser for authentication...');

        await open(verification_uri);

        return new Promise((resolve, reject) => {
            const pollingInterval = interval * 1000;

            const polling = setInterval(async () => {
                try {
                    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Accept': 'application/json',
                            'User-Agent': 'gh-auto-cli'
                        },
                        body: JSON.stringify({
                            client_id: GITHUB_CLIENT_ID,
                            device_code: device_code,
                            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
                        }),
                    });

                    const tokenData = await tokenResponse.json();

                    if (tokenResponse.ok && tokenData.access_token) {
                        clearInterval(polling);

                        console.log('\n✅ Authentication successful!');

                        // Get and display user info
                        const userInfo = await fetchUserInfo(tokenData.access_token);
                        if (userInfo) {
                            console.log(`👋 Hello, ${userInfo.name}!`);
                            console.log(`📧 Account: ${userInfo.email || userInfo.username}`);
                        }

                        // Save token securely
                        fs.writeFileSync(TOKEN_PATH, tokenData.access_token, { mode: 0o600 });
                        console.log('🔐 Token saved securely in your home directory');
                        console.log('💡 You can now close the browser tab\n');

                        resolve(tokenData.access_token);
                    } else if (tokenData.error !== 'authorization_pending') {
                        clearInterval(polling);
                        reject(new Error(tokenData.error_description || 'Authentication failed'));
                    }
                } catch (err) {
                    clearInterval(polling);
                    reject(new Error(`Polling error: ${err.message}`));
                }
            }, pollingInterval);
        });
    } catch (err) {
        console.error('\nError during authentication initiation:', err.message);
        throw err;
    }
}

export { authenticateUserWithGitHub };