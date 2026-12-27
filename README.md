# TaskFlow

TaskFlow is a lightweight to-do app built with JavaScript, Node.js, and SQLite. Organize tasks as cards in lists on private boards that you can share with other TaskFlow users.

## Run locally

These steps were tested with Node.js 24.18 and npm. Run `npm ci` to install the WebSocket server dependency.

Start the server from the project folder.

```sh
npm start
```

Open [TaskFlow](http://127.0.0.1:3000) and select **Sign up** to create an account. If you set the `PORT` environment variable, use the address printed in the terminal.

Press **Ctrl+C** in the terminal to stop the server.

## Manage boards

Select **New board**, enter a name, and choose **Create board**. Select a board to open it, rename it, or delete it. Use **My boards** to return to the overview. Deleting a board is permanent.

## Invite people

Open a board you own and choose **Members**. Enter a registered TaskFlow email and select **Invite**. The invitation appears inside TaskFlow. No email is sent.

The recipient can open **My boards** and choose **Accept** to join or **Decline** to dismiss the invitation. Pending invitations give no access. Choose **Editor** (the default) or **Viewer** when inviting someone.

## Board roles

- **Owner** can manage members, rename or delete the board, and edit all its content. To change a role or remove a member, open **Members**. Ownership stays with the board creator.
- **Editor** can add, change, and delete lists and cards, and move cards.
- **Viewer** can read the board, card details, and member list. They cannot change board content.

## Manage lists

Open a board and choose **Add list**. Give the list a name, then select **Add list** to save it. New lists appear on the right. Use the pencil to rename a list or the trash icon to delete it. Deleting a board removes all its lists.

## Manage cards

Choose **Add card** under a list, enter a title of up to 200 characters, and select **Add card** to save it. Select a card to edit its title or choose **Delete card** and confirm. Deleting a list or board also deletes its cards.

## Card details

When creating or editing a card, you can add a description, a due date, and labels separated by commas. Add checklist items with **Enter** or **Add**. Check off completed items, edit their text, or use **×** to remove them. Save the card to keep your changes.

Cards show labels, a due date, and checklist progress on the board. Overdue dates use your local calendar. Details stay with the card when you move it.

## Assign cards

When adding or editing a card, check one or more board members under **Assigned to** and save. Uncheck everyone to clear the assignment. Any current member, including a viewer, can be assigned. Removing someone from a board clears their assignments on that board.

## Comment on a card

Open a saved card and scroll to **Comments**. Owners and editors can write up to 2,000 characters and select **Post comment**. Each comment is saved immediately with the author's email and time. Viewers can read the conversation. The thread moves with the card and is deleted with it.

## Move cards

Drag a card within a list or to another list on the same board. The purple line shows where it will land. On a touchscreen, drag the dotted handle. Press Escape during a drag to cancel.

With a card focused, use **Alt + Up/Down** to reorder it or **Alt + Left/Right** to move it to the end of a neighboring list. TaskFlow saves the order automatically.

## Live updates

Keep the board open in two browser sessions to see changes to lists, cards, comments and permissions without reloading. The status in the header shows when TaskFlow is reconnecting. After a disconnect, the browser reloads the latest board state. Use one TaskFlow server process for all connected users.

## Notifications

The header bell counts unread notifications. Select it to see the 50 most recent items, newest first. Select an item to mark it as read and open the invitation, board, or card. **Mark all as read** clears the count across your sessions.

You'll receive notifications for board invitations, responses to your invitations, changes to your role, new card assignments, and comments by other board members. Responding to an invitation removes its notification. Losing board access removes the related notifications.

## Local data

On first startup, TaskFlow creates `data/tidy.sqlite` to store accounts, sessions, boards, lists, cards, memberships, invitations, assignments, comments, and notifications. Git ignores the `data/` folder. Sessions last up to seven days and end when you log out.

## Run the tests

```sh
npm test
```

The tests use temporary SQLite databases and leave your local data unchanged.
