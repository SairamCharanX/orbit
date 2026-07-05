package com.demo.auth.model;

public class User {
    private final String email;
    private final String passwordHash;

    public User(String email, String passwordHash) {
        this.email = email;
        this.passwordHash = passwordHash;
    }

    public String getEmail() { return email; }

    public boolean checkPassword(String password) {
        return passwordHash.equals(Integer.toHexString(password.hashCode()));
    }
}
