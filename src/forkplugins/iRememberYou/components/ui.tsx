/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// From Vencord Arabic, https://github.com/viciouscal/Vencord at 6ac77e829. Changed by n3k4a-Edu for N3kCord in 2026

import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings";
import { classNameFactory } from "@utils/css";
import { copyWithToast, openUserProfile } from "@utils/discord";
import { Avatar, Clickable, ContextMenuApi, Menu, React, TextInput, Tooltip, UserStore } from "@webpack/common";

import { Data, IStorageUser } from "./data";

const cl = classNameFactory("vc-i-remember-you-");

function tooltipText(user: IStorageUser) {
    const { updatedAt } = user.extra || {};
    const updatedAtContent = updatedAt ? new Intl.DateTimeFormat().format(updatedAt) : null;
    return `${user.username ?? user.tag}, updated at ${updatedAtContent}`;
}

function UsersCollectionRows({ usersCollection }: { usersCollection: Data["usersCollection"]; }) {
    if (Object.keys(usersCollection).length === 0) return (
        <Paragraph>
            Nobody is in the list yet
        </Paragraph>
    );

    return (
        <>
            {Object.entries(usersCollection)
                .map(([id, { users, name }]) => ({ id, name, users: Object.values(users) }))
                .sort((a, b) => b.users.length - a.users.length)
                .map(({ id, name, users }) => (
                    <aside key={id}>
                        <div className={cl("header-container")}>
                            <Heading tag="h3" className={cl("header-name")}>{name}</Heading>
                            <div className={cl("header-btns")}>
                                {users.map(u => <UserRow key={u.id} user={u} />)}
                            </div>
                        </div>
                    </aside>
                ))}
        </>
    );
}

function UserRow({ user, allowOwner = true }: { user: IStorageUser, allowOwner?: boolean; }) {
    return (
        <div key={user.id} className={cl("user-row")}>
            <div className={cl("user")}>
                <Clickable onClick={() => openUserProfile(user.id)}>
                    <span className={cl("user-avatar")}>
                        <Avatar src={user.iconURL} size="SIZE_24" />
                    </span>
                </Clickable>
                <div className={cl("user-tooltip")}>
                    <Tooltip text={tooltipText(user)}>
                        {props =>
                            <Paragraph {...props} className={cl("user-username")}>
                                {user.tag} {allowOwner && user.extra?.isOwner && "(owner)"}
                            </Paragraph>
                        }
                    </Tooltip>
                    <span
                        className={cl("user-id")}
                        onContextMenu={e => {
                            e.preventDefault();
                            const userObj = UserStore.getUser(user.id);
                            if (userObj) {
                                ContextMenuApi.openContextMenu(e, () => (
                                    <Menu.Menu
                                        navId="user-context-menu"
                                        onClose={ContextMenuApi.closeContextMenu}
                                        aria-label="User Options"
                                    >
                                        <Menu.MenuItem
                                            id="copy-user-id"
                                            label="Copy User ID"
                                            action={() => copyWithToast(user.id, "User ID copied to clipboard")}
                                        />
                                        <Menu.MenuItem
                                            id="view-profile"
                                            label="View Profile"
                                            action={() => openUserProfile(user.id)}
                                        />
                                    </Menu.Menu>
                                ));
                            }
                        }}
                    >
                        <Clickable onClick={() => copyWithToast(user.id, "User ID copied to clipboard")}>
                            <Paragraph>
                                {user.id}
                            </Paragraph>
                        </Clickable>
                    </span>
                </div>
            </div>
        </div>
    );
}

function SearchElement({ usersCollection }: { usersCollection: Data["usersCollection"]; }) {
    const [current, setCurrent] = React.useState("");
    // Someone can be in more than one server
    const list: IStorageUser[] = Object.values(Object.assign({}, ...Object.values(usersCollection).map(({ users }) => users)));
    const search = current.toLowerCase();

    return (
        <section className={cl("search")}>
            <TextInput placeholder="Filter by tag, username" name="Filter" onChange={setCurrent} />
            {current && (
                <div className={cl("search-user")}>
                    {list.filter(user => `${user.tag} ${user.username}`.toLowerCase().includes(search))
                        .map(user => <UserRow key={user.id} user={user} allowOwner={false} />)}
                </div>
            )}
        </section>
    );
}

export function DataUI({ data }: { data: Data; }) {
    const [usersCollection, setUsersCollection] = React.useState(data.usersCollection);

    return (
        <SettingsTab>
            <Card>
                <Paragraph>
                    The people you wrote to in direct messages, mentioned or replied to, the owners of your servers, and members of servers you own. The list stays on this computer
                </Paragraph>
                <SearchElement usersCollection={usersCollection} />
                <Button
                    variant="dangerSecondary"
                    onClick={async () => {
                        await data.clear();
                        setUsersCollection(data.usersCollection);
                    }}
                >
                    Clear the list
                </Button>
            </Card>
            <div className={cl("rows")}>
                <UsersCollectionRows usersCollection={usersCollection} />
            </div>
        </SettingsTab>
    );
}

export default wrapTab(DataUI, "IRememberYouTab");
