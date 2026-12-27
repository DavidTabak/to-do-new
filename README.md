# TaskFlow

TaskFlow is a lightweight to-do app built with JavaScript, Node.js, and SQLite. Organize tasks as cards in lists on your private boards.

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

## Manage cards

Choose **Add card** under a list, enter a title of up to 200 characters, and select **Add card** to save it. Select a card to edit its title or choose **Delete card** and confirm. Deleting a list or board also deletes its cards.

## Move cards

Drag a card within a list or to another list on the same board. The purple line shows where it will land. On a touchscreen, drag the dotted handle. Press Escape during a drag to cancel.

With a card focused, use **Alt + Up/Down** to reorder it or **Alt + Left/Right** to move it to the end of a neighboring list. TaskFlow saves the order automatically.

## Local data

On first startup, TaskFlow creates `data/tidy.sqlite` to store accounts, sessions, boards, lists, and cards. Git ignores the `data/` folder. Sessions last up to seven days and end when you log out.

## Run the tests

```sh
npm test
```

The tests use temporary SQLite databases and leave your local data unchanged.
