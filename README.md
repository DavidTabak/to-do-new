# TaskFlow

TaskFlow is a lightweight to-do app built with JavaScript, Node.js, and SQLite. Each account has private boards with its own lists.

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

## Manage lists

Open a board and choose **Add list**. Give the list a name, then select **Add list** to save it. New lists appear on the right. Use the pencil to rename a list or the trash icon to delete it. Deleting a board removes all its lists.

## Local data

On first startup, TaskFlow creates `data/tidy.sqlite` to store accounts, sessions, boards, and lists. Git ignores the `data/` folder. Sessions last up to seven days and end when you log out.

## Run the tests

```sh
npm test
```

The tests use temporary SQLite databases and leave your local data unchanged.
