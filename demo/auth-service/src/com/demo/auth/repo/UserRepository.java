package com.demo.auth.repo;

import java.util.HashMap;
import java.util.Map;

import com.demo.auth.model.User;

public class UserRepository {
    private final Map<String, User> table = new HashMap<>();

    public User findByEmail(String email) {
        return table.get(email);
    }

    public void save(User user) {
        table.put(user.getEmail(), user);
    }
}
