# TaskFlow

TaskFlow is a lightweight to-do app built with JavaScript, Node.js, and SQLite. Each account has its own private boards. Lists and cards are planned.

## Run locally

These steps were tested with Node.js 24.18 and npm. TaskFlow uses only built-in Node.js modules, so you can skip `npm install`.

Start the server from the project folder.

```sh
npm start
```

Open [TaskFlow](http://127.0.0.1:3000) and select **Sign up** to create an account. If you set the `PORT` environment variable, use the address printed in the terminal.

Press **Ctrl+C** in the terminal to stop the server.

## Manage boards

Select **New board**, enter a name, and choose **Create board**. Select a board to open it, rename it, or delete it. Use **My boards** to return to the overview. Deleting a board is permanent.

## Local data

On first startup, TaskFlow creates `data/tidy.sqlite` to store accounts, sessions, and boards. Git ignores the `data/` folder. Sessions last up to seven days and end when you log out.

## Run the tests

```sh
npm test
```

The authentication and board tests use temporary SQLite databases and leave your local data unchanged.
