package com.mywebsite.admin.exception;

import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;

/**
 * Restore 的前置条件 {@code expectedWorkingCopyHash} 与服务端当前工作副本不一致（别处已保存改动）。
 *
 * <p>仍是 {@link ErrorCode#CONFLICT}（HTTP 409）；响应 {@code data.currentWorkingCopyHash} 给出当前值，
 * 与 {@link AdminLiveRevisionConflictException} 同样由 admin handler 单独输出。
 */
public class AdminWorkingCopyConflictException extends BusinessException {

    private final String currentWorkingCopyHash;

    public AdminWorkingCopyConflictException(String currentWorkingCopyHash) {
        super(ErrorCode.CONFLICT);
        this.currentWorkingCopyHash = currentWorkingCopyHash;
    }

    public String getCurrentWorkingCopyHash() {
        return currentWorkingCopyHash;
    }
}
